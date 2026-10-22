// SPDX-License-Identifier: Apache-2.0

import { issuerConfigSchema, verifyIssuerSchema, type IssuerConfigDto } from '@issuer-dashboard/shared';
import type { FastifyInstance } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import { getIssuerConfig, getIssuerConfigDto, saveIssuerConfig } from '../services/settingsService.js';
import { verifyIssuerConnection } from '../services/issuerService.js';

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/config', async () => {
    const dto: IssuerConfigDto = await getIssuerConfigDto();
    return { status: 200, data: dto };
  });

  app.put('/config', async (req, reply) => {
    const body = parseOr400(issuerConfigSchema, req.body, reply);
    if (!body) return;
    // Empty issuerKey means "keep the existing key" (write-only secret UX).
    const current = await getIssuerConfig();
    await saveIssuerConfig({
      issuerKey: body.issuerKey || current.issuerKey,
      issuerDomain: body.issuerDomain,
      issuerAdminDomain: body.issuerAdminDomain,
      issuerDid: body.issuerDid,
    });
    return { status: 200, message: 'saved' };
  });

  // Probe the Issuer Service connection (key defaults to the stored one when blank).
  app.post('/config/verify', async (req, reply) => {
    const body = parseOr400(verifyIssuerSchema, req.body, reply);
    if (!body) return;
    const result = await verifyIssuerConnection(body);
    return { status: 200, data: result };
  });
}
