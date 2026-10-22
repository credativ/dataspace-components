// SPDX-License-Identifier: Apache-2.0

import { settingsSchema, verifyBasyxSchema } from '@edc-dashboard/shared';
import type { FastifyInstance } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import { verifyBaSyxConnection } from '../services/edc/index.js';
import { getSettings, saveBasyxSettings } from '../services/settingsService.js';

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/settings', async () => ({ status: 200, data: await getSettings() }));

  app.put('/settings', async (req, reply) => {
    const body = parseOr400(settingsSchema, req.body, reply);
    if (!body) return;
    await saveBasyxSettings(body);
    return { status: 200, data: await getSettings(), message: 'Settings saved successfully.' };
  });

  // Probe the BaSyx connection with the supplied URLs (secret comes from OpenBao).
  app.post('/settings/basyx/verify', async (req, reply) => {
    const body = parseOr400(verifyBasyxSchema, req.body, reply);
    if (!body) return;
    const result = await verifyBaSyxConnection(body);
    return { status: 200, data: result };
  });
}
