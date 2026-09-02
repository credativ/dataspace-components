import {
  credentialRequestTemplateSchema,
  participantConfigSchema,
  verifyIdentityHubSchema,
  type ParticipantConfigDto,
} from '@edc-dashboard/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import {
  IdentityHubError,
  createParticipant,
  deleteParticipant,
  listCredentials,
  listParticipants,
  patchDidEndpoint,
  queryDids,
  requestCredential,
  verifyIdentityHubConnection,
} from '../services/identityHubService.js';
import { getParticipantConfig, saveParticipantConfig } from '../services/settingsService.js';
import { deleteTemplate, listTemplates, saveTemplate } from '../services/templateService.js';

function handleError(e: unknown, reply: FastifyReply): FastifyReply {
  if (e instanceof IdentityHubError) {
    return reply.code(e.status).send({ status: e.status, detail: e.detail });
  }
  return reply.code(500).send({ status: 500, message: (e as Error).message });
}

function requireParticipantId(req: { query: unknown }, reply: FastifyReply): string | undefined {
  const id = (req.query as { participantId?: string }).participantId;
  if (!id) {
    void reply.code(400).send({ status: 400, message: 'participantId query parameter is required' });
    return undefined;
  }
  return id;
}

export async function identityHubRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  /* -------------------------------- config ----------------------------- */
  app.get('/identityhub/config', async () => {
    const cfg = await getParticipantConfig();
    const dto: ParticipantConfigDto = {
      participantDomain: cfg.participantDomain,
      participantEdcDomain: cfg.participantEdcDomain,
      participantDid: cfg.participantDid,
      issuerDid: cfg.issuerDid,
      participantKeySet: Boolean(cfg.participantKey),
    };
    return { status: 200, data: dto };
  });

  app.put('/identityhub/config', async (req, reply) => {
    const body = parseOr400(participantConfigSchema, req.body, reply);
    if (!body) return;
    // Empty participantKey means "keep the existing key" (mirrors write-only secret UX).
    const current = await getParticipantConfig();
    await saveParticipantConfig({
      participantKey: body.participantKey || current.participantKey,
      participantDomain: body.participantDomain,
      participantEdcDomain: body.participantEdcDomain,
      participantDid: body.participantDid,
      issuerDid: body.issuerDid,
    });
    return { status: 200, message: 'saved' };
  });

  // Probe the IdentityHub connection (key defaults to the stored one when blank).
  app.post('/identityhub/config/verify', async (req, reply) => {
    const body = parseOr400(verifyIdentityHubSchema, req.body, reply);
    if (!body) return;
    const result = await verifyIdentityHubConnection(body);
    return { status: 200, data: result };
  });

  /* ------------------------------ participants ------------------------- */
  app.get('/identityhub/participants', async (_req, reply) => {
    try {
      return { status: 200, data: await listParticipants() };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  app.post('/identityhub/participants', async (req, reply) => {
    try {
      return { status: 200, data: await createParticipant(req.body) };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  app.delete('/identityhub/participants/:did', async (req, reply) => {
    try {
      await deleteParticipant(decodeURIComponent((req.params as { did: string }).did));
      return { status: 200, message: 'deleted' };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  /* ------------------------------ credentials -------------------------- */
  app.get('/identityhub/credentials', async (req, reply) => {
    const participantId = requireParticipantId(req, reply);
    if (!participantId) return;
    try {
      return { status: 200, data: await listCredentials(participantId) };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  app.post('/identityhub/credentials/request', async (req, reply) => {
    const participantId = requireParticipantId(req, reply);
    if (!participantId) return;
    try {
      return { status: 200, data: await requestCredential(participantId, req.body) };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  /* ------------------------------ DID documents ------------------------ */
  app.post('/identityhub/dids/query', async (req, reply) => {
    const participantId = requireParticipantId(req, reply);
    if (!participantId) return;
    try {
      return { status: 200, data: await queryDids(participantId) };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  app.patch('/identityhub/dids/:did/endpoints', async (req, reply) => {
    const participantId = requireParticipantId(req, reply);
    if (!participantId) return;
    try {
      const did = decodeURIComponent((req.params as { did: string }).did);
      return { status: 200, data: await patchDidEndpoint(participantId, did, req.body) };
    } catch (e) {
      return handleError(e, reply);
    }
  });

  /* --------------------------- request templates ----------------------- */
  app.get('/identityhub/templates', async () => ({ status: 200, data: await listTemplates() }));

  app.put('/identityhub/templates/:name', async (req, reply) => {
    const name = decodeURIComponent((req.params as { name: string }).name);
    const body = parseOr400(credentialRequestTemplateSchema, { name, content: req.body }, reply);
    if (!body) return;
    return { status: 200, data: await saveTemplate(body) };
  });

  app.delete('/identityhub/templates/:name', async (req, reply) => {
    const name = decodeURIComponent((req.params as { name: string }).name);
    const ok = await deleteTemplate(name);
    if (!ok) return reply.code(404).send({ status: 404, message: 'Template not found' });
    return { status: 200, message: 'deleted' };
  });
}
