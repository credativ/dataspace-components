// SPDX-License-Identifier: Apache-2.0

import { DEFINITION_RESOURCE_TYPES, definitionTemplateSchema, type DefinitionResourceType } from '@issuer-dashboard/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import { deleteTemplate, listTemplates, saveTemplate } from '../services/definitionTemplateService.js';

function validResourceType(raw: string, reply: FastifyReply): DefinitionResourceType | undefined {
  if ((DEFINITION_RESOURCE_TYPES as readonly string[]).includes(raw)) {
    return raw as DefinitionResourceType;
  }
  void reply.code(404).send({ status: 404, message: 'Unknown resource type' });
  return undefined;
}

export async function definitionRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/definitions/:resourceType', async (req, reply) => {
    const rt = validResourceType((req.params as { resourceType: string }).resourceType, reply);
    if (!rt) return;
    return { status: 200, data: await listTemplates(rt) };
  });

  app.put('/definitions/:resourceType/:name', async (req, reply) => {
    const rt = validResourceType((req.params as { resourceType: string }).resourceType, reply);
    if (!rt) return;
    const name = decodeURIComponent((req.params as { name: string }).name);
    const body = parseOr400(definitionTemplateSchema, { resourceType: rt, name, content: req.body }, reply);
    if (!body) return;
    return { status: 200, data: await saveTemplate(body) };
  });

  app.delete('/definitions/:resourceType/:name', async (req, reply) => {
    const rt = validResourceType((req.params as { resourceType: string }).resourceType, reply);
    if (!rt) return;
    const name = decodeURIComponent((req.params as { name: string }).name);
    const ok = await deleteTemplate(rt, name);
    if (!ok) return reply.code(404).send({ status: 404, message: 'Definition not found' });
    return { status: 200, message: 'deleted' };
  });
}
