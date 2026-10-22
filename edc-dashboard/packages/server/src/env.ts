// SPDX-License-Identifier: Apache-2.0

import 'dotenv/config';

/** Normalize BASE_PATH: strip trailing slashes so it can be concatenated safely. */
function normalizeBasePath(raw: string | undefined): string {
  return (raw ?? '').replace(/\/+$/, '');
}

function buildDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const host = process.env.PGHOST ?? 'localhost';
  const port = process.env.PGPORT ?? '5432';
  const db = process.env.PGDATABASE ?? 'edcdashboard';
  const user = process.env.PGUSER ?? 'edcdashboard';
  const password = process.env.PGPASSWORD ?? '';
  const auth = password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}` : encodeURIComponent(user);
  return `postgres://${auth}@${host}:${port}/${db}`;
}

export const env = {
  port: Number(process.env.PORT ?? 3005),
  basePath: normalizeBasePath(process.env.BASE_PATH),
  databaseUrl: buildDatabaseUrl(),
  sessionSecret: process.env.SESSION_SECRET ?? '',
  nodeEnv: process.env.NODE_ENV ?? 'development',

  // EDC connector management API
  apiKey: process.env.API_KEY ?? '',
  assetUrl: process.env.ASSET_URL ?? '',
  policyUrl: process.env.POLICY_URL ?? '',
  contractUrl: process.env.CONTRACT_URL ?? '',
  catalogUrl: process.env.CATALOG_URL ?? '',
  contractNegotiationUrl: process.env.CONTRACT_NEGOTIATION_URL ?? '',
  agreementsUrl: process.env.AGREEMENTS_URL ?? '',
  transferProcessUrl: process.env.TRANSFER_PROCESS_URL ?? '',
  transferInfoUrl: process.env.TRANSFER_INFO_URL ?? '',

  // Deterministic asset id namespace (UUIDv5)
  assetIdNamespace: process.env.ASSET_ID_NAMESPACE ?? 'a1e6f2c4-3b7d-5e8f-9a0b-1c2d3e4f5a6b',

  // Directory of policy-definition template files (baked into the image; may be
  // overridden by a mounted ConfigMap in Kubernetes).
  policyTemplatesDir: process.env.POLICY_TEMPLATES_DIR ?? '/app/policy-templates',

  // BaSyx AAS integration
  basyxServerUrl: process.env.BASYX_SERVER_URL ?? '',
  basyxAuthUrl: process.env.BASYX_AUTH_URL ?? '',
  basyxClientId: process.env.BASYX_CLIENT_ID ?? '',
  basyxClientSecretKeyName: process.env.BASYX_CLIENT_SECRET_KEY_NAME ?? '',
  basyxClientSecret: process.env.BASYX_CLIENT_SECRET ?? '',

  // IdentityHub / participant (participant-seeder integration)
  participantKey: process.env.PARTICIPANT_KEY ?? '',
  participantDomain: process.env.PARTICIPANT_DOMAIN ?? '',
  participantEdcDomain: process.env.PARTICIPANT_EDC_DOMAIN ?? '',
  participantDid: process.env.PARTICIPANT_DID ?? '',
  issuerDid: process.env.ISSUER_DID ?? '',

  // Optional mTLS client cert for IdentityHub calls (mirrors the seeder)
  clientCert: process.env.CLIENT_CERT ?? '',
  clientKey: process.env.CLIENT_KEY ?? '',
  clientKeyPassword: process.env.CLIENT_KEY_PASSWORD ?? '',

  // Initial admin user, seeded on first startup when no users exist
  initUserName: process.env.INIT_USER_NAME ?? '',
  initUserEmail: process.env.INIT_USER_EMAIL ?? '',
  initUserPassword: process.env.INIT_USER_PASSWORD ?? '',
} as const;

export type Env = typeof env;
