// SPDX-License-Identifier: Apache-2.0

import type { IssuerConfigDto } from '@issuer-dashboard/shared';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { appSettings, type AppSettingsRow } from '../db/schema.js';
import { env } from '../env.js';

const SINGLETON_ID = 'singleton';

async function getRow(): Promise<AppSettingsRow | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.id, SINGLETON_ID)).limit(1);
  return row ?? null;
}

export interface IssuerConfig {
  issuerKey: string;
  issuerDomain: string;
  issuerAdminDomain: string;
  issuerDid: string;
}

/** Full Issuer Service config incl. the API key (env fallback). */
export async function getIssuerConfig(): Promise<IssuerConfig> {
  const row = await getRow();
  return {
    issuerKey: row?.issuerKey || env.issuerKey || '',
    issuerDomain: row?.issuerDomain || env.issuerDomain || '',
    issuerAdminDomain: row?.issuerAdminDomain || env.issuerAdminDomain || '',
    issuerDid: row?.issuerDid || env.issuerDid || '',
  };
}

/** Non-secret config for the client (the API key is never echoed). */
export async function getIssuerConfigDto(): Promise<IssuerConfigDto> {
  const cfg = await getIssuerConfig();
  return {
    issuerDomain: cfg.issuerDomain,
    issuerAdminDomain: cfg.issuerAdminDomain,
    issuerDid: cfg.issuerDid,
    issuerKeySet: Boolean(cfg.issuerKey),
  };
}

/** Persists the Issuer Service config (replaces the seeder's env-file write). */
export async function saveIssuerConfig(data: IssuerConfig): Promise<void> {
  await db
    .insert(appSettings)
    .values({ id: SINGLETON_ID, ...data, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: { ...data, updatedAt: new Date() },
    });
}
