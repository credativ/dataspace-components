// SPDX-License-Identifier: Apache-2.0

import {
  basyxFetchSchema,
  createAssetSchema,
  fetchCatalogSchema,
  negotiateSchema,
  newContractSchema,
  newPolicySchema,
  pullTransferDataSchema,
  rawAssetSchema,
  renderPolicyTemplateSchema,
  startTransferSchema,
  transferActionSchema,
  TRANSFER_ACTIONS,
  type TransferAction,
} from '@edc-dashboard/shared';
import { listPolicyTemplates, renderPolicyTemplate } from '../services/policyTemplateService.js';
import type { FastifyInstance } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import { deleteAgreement, getAllAgreement, getAllContractAgreements } from '../services/agreementService.js';
import {
  buildAssetBody,
  saveAssetBody,
  deleteAsset,
  deleteContract,
  deletePolicy,
  fetchBaSyxAssets,
  fetchCatalog,
  getAllContract,
  getAllContractNegotiations,
  getAllPolicy,
  getAllTransferProcesses,
  getAssets,
  getEDCMetrics,
  negotiateProcess,
  pullTransferData,
  resolveDidWeb,
  saveAsset,
  saveNewContract,
  saveNewPolicy,
  startTransferProcess,
  terminateNegotiation,
  transferAction,
} from '../services/edc/index.js';

export async function edcRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  /* -------------------------------- assets ----------------------------- */
  app.get('/assets', async (_req, reply) => {
    const result = await getAssets();
    if (result.status !== 200) return reply.code(result.status).send(result);
    if (!Array.isArray(result.data)) {
      return reply.code(502).send({ status: 502, message: 'Invalid asset collection received from the connector' });
    }
    return result;
  });

  app.post('/assets', async (req, reply) => {
    const body = parseOr400(createAssetSchema, req.body, reply);
    if (!body) return;
    const result = await saveAsset(body);
    return reply.code(result.status === 200 ? 200 : result.status).send(result);
  });

  // Raw JSON-LD spec exactly as it would be sent to the EDC — no side effects.
  app.post('/assets/preview', async (req, reply) => {
    const body = parseOr400(createAssetSchema, req.body, reply);
    if (!body) return;
    return { status: 200, data: buildAssetBody(body) };
  });

  // Submit an operator-edited raw JSON-LD asset document verbatim (upsert by @id).
  app.post('/assets/raw', async (req, reply) => {
    const body = parseOr400(rawAssetSchema, req.body, reply);
    if (!body) return;
    const result = await saveAssetBody(body as Record<string, unknown>);
    return reply.code(result.status).send(result);
  });

  // Delete an asset (EDC returns 409 with a reason when it is still referenced).
  app.delete('/assets/:id', async (req, reply) => {
    const result = await deleteAsset((req.params as { id: string }).id);
    return reply.code(result.status).send(result);
  });

  app.post('/basyx/fetch-assets', async (req, reply) => {
    const body = parseOr400(basyxFetchSchema, req.body, reply);
    if (!body) return;
    try {
      const data = await fetchBaSyxAssets(body);
      return { status: 200, data };
    } catch (e) {
      return reply.code(500).send({ status: 500, data: (e as Error).message ?? 'BaSyx error' });
    }
  });

  app.get('/did/resolve', async (req, reply) => {
    const did = String((req.query as { did?: string }).did ?? '');
    const result = await resolveDidWeb(did);
    return reply.code(result.status).send(result.data);
  });

  /* ------------------------------- policies ---------------------------- */
  // Filesystem-provided policy templates (basis for new policies).
  app.get('/policy-templates', async () => ({ status: 200, data: listPolicyTemplates() }));

  app.post('/policy-templates/render', async (req, reply) => {
    const body = parseOr400(renderPolicyTemplateSchema, req.body, reply);
    if (!body) return;
    const content = renderPolicyTemplate(body.name, body.values);
    if (content === null) return reply.code(404).send({ status: 404, message: 'Template not found' });
    return { status: 200, data: { content } };
  });

  app.get('/policies', async () => getAllPolicy());

  app.post('/policies', async (req, reply) => {
    const body = parseOr400(newPolicySchema, req.body, reply);
    if (!body) return;
    return saveNewPolicy(body.data);
  });

  app.delete('/policies/:id', async (req) => deletePolicy((req.params as { id: string }).id));

  /* ------------------------------- contracts --------------------------- */
  app.get('/contracts', async () => getAllContract());

  app.post('/contracts', async (req, reply) => {
    const body = parseOr400(newContractSchema, req.body, reply);
    if (!body) return;
    return saveNewContract(body);
  });

  app.delete('/contracts/:id', async (req) => deleteContract((req.params as { id: string }).id));

  /* -------------------------- catalog / negotiate ---------------------- */
  app.post('/catalog/fetch', async (req, reply) => {
    const body = parseOr400(fetchCatalogSchema, req.body, reply);
    if (!body) return;
    return fetchCatalog(body);
  });

  app.post('/negotiate', async (req, reply) => {
    const body = parseOr400(negotiateSchema, req.body, reply);
    if (!body) return;
    return negotiateProcess(body);
  });

  /* ----------------------------- negotiations -------------------------- */
  app.get('/negotiations', async () => getAllContractNegotiations());

  app.post('/negotiations/:id/terminate', async (req, reply) => {
    const body = parseOr400(transferActionSchema, req.body ?? {}, reply);
    if (!body) return;
    const r = await terminateNegotiation((req.params as { id: string }).id, body.reason);
    return reply.code(r.status === 200 ? 200 : r.status).send(r);
  });

  app.get('/transfers', async () => getAllTransferProcesses());

  app.post('/transfers/start', async (req, reply) => {
    const body = parseOr400(startTransferSchema, req.body, reply);
    if (!body) return;
    return startTransferProcess(body);
  });

  // Server-side data pull from an EDR endpoint (avoids browser CORS/DNS/TLS).
  app.post('/transfers/data', async (req, reply) => {
    const body = parseOr400(pullTransferDataSchema, req.body, reply);
    if (!body) return;
    const r = await pullTransferData(body.endpoint, body.authorization);
    return reply.code(r.status === 200 ? 200 : r.status).send(r);
  });

  // Transfer-process state-machine actions (terminate/suspend/resume/deprovision).
  app.post('/transfers/:id/:action', async (req, reply) => {
    const { id, action } = req.params as { id: string; action: string };
    if (!(TRANSFER_ACTIONS as readonly string[]).includes(action)) {
      return reply.code(400).send({ status: 400, message: `Unknown transfer action "${action}"` });
    }
    const body = parseOr400(transferActionSchema, req.body ?? {}, reply);
    if (!body) return;
    const r = await transferAction(id, action as TransferAction, body.reason);
    return reply.code(r.status === 200 ? 200 : r.status).send(r);
  });

  /* ------------------------------ agreements --------------------------- */
  app.get('/agreements', async () => ({ status: 200, data: await getAllAgreement() }));

  app.delete('/agreements/:id', async (req, reply) => {
    const ok = await deleteAgreement((req.params as { id: string }).id);
    if (!ok) return reply.code(404).send({ status: 404, message: 'Agreement not found' });
    return { status: 200, message: 'Agreement deleted successfully' };
  });

  app.get('/contract-agreements', async () => getAllContractAgreements());

  /* -------------------------------- metrics ---------------------------- */
  app.get('/metrics', async (_req, reply) => {
    try {
      return { status: 200, data: await getEDCMetrics() };
    } catch (e) {
      return reply.code(500).send({ status: 500, message: (e as Error).message });
    }
  });
}
