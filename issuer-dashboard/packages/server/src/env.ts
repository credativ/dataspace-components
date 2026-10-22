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
  const db = process.env.PGDATABASE ?? 'issuerdashboard';
  const user = process.env.PGUSER ?? 'issuerdashboard';
  const password = process.env.PGPASSWORD ?? '';
  const auth = password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}` : encodeURIComponent(user);
  return `postgres://${auth}@${host}:${port}/${db}`;
}

export const env = {
  port: Number(process.env.PORT ?? 3006),
  basePath: normalizeBasePath(process.env.BASE_PATH),
  databaseUrl: buildDatabaseUrl(),
  sessionSecret: process.env.SESSION_SECRET ?? '',
  nodeEnv: process.env.NODE_ENV ?? 'development',

  // Issuer Service
  issuerKey: process.env.ISSUER_KEY ?? '',
  issuerDomain: process.env.ISSUER_DOMAIN ?? '',
  // Optional separate admin API base URL; falls back to issuerDomain when unset.
  issuerAdminDomain: process.env.ISSUER_ADMIN_DOMAIN ?? '',
  issuerDid: process.env.ISSUER_DID ?? '',

  // Optional extra CA PEM to trust for Issuer Service calls (self-signed test clusters).
  issuerCaCertPem: process.env.ISSUER_CA_CERT_PEM ?? '',

  // Optional mTLS client cert for Issuer Service calls (file paths).
  clientCert: process.env.CLIENT_CERT ?? '',
  clientKey: process.env.CLIENT_KEY ?? '',
  clientKeyPassword: process.env.CLIENT_KEY_PASSWORD ?? '',

  // Initial admin user, seeded on first startup when no users exist
  initUserName: process.env.INIT_USER_NAME ?? '',
  initUserEmail: process.env.INIT_USER_EMAIL ?? '',
  initUserPassword: process.env.INIT_USER_PASSWORD ?? '',
} as const;

export type Env = typeof env;
