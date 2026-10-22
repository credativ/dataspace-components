// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import { authRoutes } from './auth.js';
import { edcRoutes } from './edc.js';
import { identityHubRoutes } from './identityhub.js';
import { settingsRoutes } from './settings.js';
import { userRoutes } from './users.js';

/** Registers all JSON API routes (the caller supplies the prefix). */
export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(settingsRoutes);
  await app.register(edcRoutes);
  await app.register(identityHubRoutes);
}
