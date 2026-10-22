// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { UpstreamLogger } from '../lib/logger.js';
import { db } from './client.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Locate the generated `drizzle/` migrations folder. The relative depth differs
 * between the dev entry (`src/db/migrate.ts`) and the bundled runtime
 * (`dist/index.js`), so probe the plausible locations (and honour an explicit
 * MIGRATIONS_DIR override) and pick whichever actually contains the journal.
 */
function resolveMigrationsFolder(): string | undefined {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(dirname, '../drizzle'), // bundled: dist/ -> server/drizzle
    path.resolve(dirname, '../../drizzle'), // dev: src/db/ -> server/drizzle
    path.resolve(process.cwd(), 'drizzle'),
  ].filter((p): p is string => Boolean(p));
  return candidates.find((p) => fs.existsSync(path.join(p, 'meta', '_journal.json')));
}

/**
 * Apply pending Drizzle migrations on startup. The baseline migration is written
 * with CREATE TABLE IF NOT EXISTS so it is a no-op on databases that still carry
 * the tables from the previous runtime-DDL bootstrap; later migrations are normal
 * versioned ALTERs. (The session table is still managed by connect-pg-simple.)
 */
export async function runMigrations(log: UpstreamLogger): Promise<void> {
  const migrationsFolder = resolveMigrationsFolder();
  if (!migrationsFolder) {
    throw new Error(
      'Could not locate the drizzle/ migrations folder. Set MIGRATIONS_DIR or ensure it is shipped alongside the server.',
    );
  }
  log.info({ migrationsFolder }, 'Applying database migrations');
  await migrate(db, { migrationsFolder });
}
