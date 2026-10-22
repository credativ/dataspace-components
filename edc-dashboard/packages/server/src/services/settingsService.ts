// SPDX-License-Identifier: Apache-2.0

import type { SettingsDto, SettingsInput } from '@edc-dashboard/shared';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { appSettings, type AppSettingsRow } from '../db/schema.js';
import { env } from '../env.js';

const SINGLETON_ID = 'singleton';

async function getRow(): Promise<AppSettingsRow | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.id, SINGLETON_ID)).limit(1);
  return row ?? null;
}

/** Non-secret settings, with env fallbacks (mirrors the legacy getSettings). */
export async function getSettings(): Promise<SettingsDto> {
  const row = await getRow();
  return {
    basyxServerUrl: row?.basyxServerUrl || env.basyxServerUrl || '',
    basyxAuthUrl: row?.basyxAuthUrl || env.basyxAuthUrl || '',
    basyxClientId: row?.basyxClientId || env.basyxClientId || '',
    basyxClientSecretKeyName: row?.basyxClientSecretKeyName || env.basyxClientSecretKeyName || '',
    participantDomain: row?.participantDomain || env.participantDomain || '',
    participantEdcDomain: row?.participantEdcDomain || env.participantEdcDomain || '',
    participantDid: row?.participantDid || env.participantDid || '',
    issuerDid: row?.issuerDid || env.issuerDid || '',
    participantKeySet: Boolean(row?.participantKey || env.participantKey),
  };
}

/** BaSyx settings edited via the Settings page (participant fields untouched here). */
export async function saveBasyxSettings(data: SettingsInput): Promise<void> {
  await db
    .insert(appSettings)
    .values({
      id: SINGLETON_ID,
      basyxServerUrl: data.basyxServerUrl ?? '',
      basyxAuthUrl: data.basyxAuthUrl ?? '',
      basyxClientId: data.basyxClientId ?? '',
      basyxClientSecretKeyName: data.basyxClientSecretKeyName ?? '',
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: {
        basyxServerUrl: data.basyxServerUrl ?? '',
        basyxAuthUrl: data.basyxAuthUrl ?? '',
        basyxClientId: data.basyxClientId ?? '',
        basyxClientSecretKeyName: data.basyxClientSecretKeyName ?? '',
        updatedAt: new Date(),
      },
    });
}

export interface ParticipantConfig {
  participantKey: string;
  participantDomain: string;
  participantEdcDomain: string;
  participantDid: string;
  issuerDid: string;
}

/** Full IdentityHub/participant config incl. the API key (env fallback). */
export async function getParticipantConfig(): Promise<ParticipantConfig> {
  const row = await getRow();
  return {
    participantKey: row?.participantKey || env.participantKey || '',
    participantDomain: row?.participantDomain || env.participantDomain || '',
    participantEdcDomain: row?.participantEdcDomain || env.participantEdcDomain || '',
    participantDid: row?.participantDid || env.participantDid || '',
    issuerDid: row?.issuerDid || env.issuerDid || '',
  };
}

/** Persists the participant config (replaces the seeder's env-file write). */
export async function saveParticipantConfig(data: ParticipantConfig): Promise<void> {
  await db
    .insert(appSettings)
    .values({ id: SINGLETON_ID, ...data, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: { ...data, updatedAt: new Date() },
    });
}
