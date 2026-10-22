// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import { authRoutes } from './auth.js';
import { definitionRoutes } from './definitions.js';
import { issuerRoutes } from './issuer.js';
import { settingsRoutes } from './settings.js';
import { userRoutes } from './users.js';

/** Registers all JSON API routes (the caller supplies the prefix). */
export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  await app.register(authRoutes);
  await app.register(userRoutes);
  await app.register(settingsRoutes);
  await app.register(issuerRoutes);
  await app.register(definitionRoutes);
}
