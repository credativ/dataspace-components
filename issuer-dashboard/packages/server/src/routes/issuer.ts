// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../plugins/auth.js';
import {
  createAttestation,
  createCredentialDefinition,
  createHolder,
  createIssuer,
  deleteAttestation,
  deleteCredentialDefinition,
  deleteHolder,
  deleteIssuer,
  listAttestations,
  listCredentialDefinitions,
  listHolders,
  listIssuedCredentials,
  listIssuers,
  updateCredentialDefinition,
  updateHolder,
} from '../services/issuerService.js';

// IssuerError thrown by the service layer is shaped centrally by the global
// error handler in app.ts (→ { status, detail }); handlers below just throw.

export async function issuerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  /* -------------------------------- issuers ---------------------------- */
  app.get('/issuers', async () => ({ status: 200, data: await listIssuers() }));
  app.post('/issuers', async (req) => ({ status: 200, data: await createIssuer(req.body) }));
  app.delete('/issuers/:id', async (req) => {
    await deleteIssuer(decodeURIComponent((req.params as { id: string }).id));
    return { status: 200, message: 'deleted' };
  });

  /* ------------------------------ attestations ------------------------- */
  app.get('/attestations', async () => ({ status: 200, data: await listAttestations() }));
  app.post('/attestations', async (req) => ({ status: 200, data: await createAttestation(req.body) }));
  app.delete('/attestations/:id', async (req) => {
    await deleteAttestation(decodeURIComponent((req.params as { id: string }).id));
    return { status: 200, message: 'deleted' };
  });

  /* -------------------------- credential definitions ------------------- */
  app.get('/credential-definitions', async () => ({ status: 200, data: await listCredentialDefinitions() }));
  app.post('/credential-definitions', async (req) => ({ status: 200, data: await createCredentialDefinition(req.body) }));
  app.put('/credential-definitions', async (req) => ({ status: 200, data: await updateCredentialDefinition(req.body) }));
  app.delete('/credential-definitions/:id', async (req) => {
    await deleteCredentialDefinition(decodeURIComponent((req.params as { id: string }).id));
    return { status: 200, message: 'deleted' };
  });

  /* --------------------------- issued credentials ---------------------- */
  app.get('/issued-credentials', async () => ({ status: 200, data: await listIssuedCredentials() }));

  /* -------------------------------- holders ---------------------------- */
  app.get('/holders', async () => ({ status: 200, data: await listHolders() }));
  app.post('/holders', async (req) => ({ status: 200, data: await createHolder(req.body) }));
  app.put('/holders', async (req) => ({ status: 200, data: await updateHolder(req.body) }));
  app.delete('/holders/:id', async (req) => {
    await deleteHolder(decodeURIComponent((req.params as { id: string }).id));
    return { status: 200, message: 'deleted' };
  });
}
