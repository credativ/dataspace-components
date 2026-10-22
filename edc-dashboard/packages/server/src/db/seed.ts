// SPDX-License-Identifier: Apache-2.0

import type { FastifyBaseLogger } from 'fastify';
import { env } from '../env.js';
import { countUsers, createUser } from '../services/userService.js';

/**
 * Idempotent startup seeding (replaces the legacy config/init.js). BaSyx and
 * participant defaults are not persisted — the settings getters fall back to env
 * on read, so only the initial admin user needs seeding.
 */
export async function seedInitialData(log: FastifyBaseLogger): Promise<void> {
  if (!env.initUserEmail || !env.initUserPassword) {
    log.info('[seed] No INIT_USER_* env vars set, skipping initial user seeding.');
    return;
  }
  if ((await countUsers()) > 0) {
    log.info('[seed] Users already exist, skipping initial user seeding.');
    return;
  }
  await createUser({
    name: env.initUserName || 'Admin',
    email: env.initUserEmail,
    password: env.initUserPassword,
  });
  log.info(`[seed] Initial user created: ${env.initUserEmail}`);
}
