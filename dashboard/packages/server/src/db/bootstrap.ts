import type { Pool } from 'pg';

/**
 * Idempotent schema bootstrap, run once on startup. This mirrors the repo-wide
 * "autocreate" convention (identity-hub's EDC_SQL_SCHEMA_AUTOCREATE,
 * dataspace-core's postInitApplicationSQL) and keeps the schema in lock-step
 * with db/schema.ts. drizzle-kit can generate versioned migrations later; until
 * then this CREATE TABLE IF NOT EXISTS block is the source of truth at runtime.
 * (The session table is created separately by connect-pg-simple.)
 */
const DDL = /* sql */ `
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_settings (
  id                           text PRIMARY KEY DEFAULT 'singleton',
  basyx_server_url             text NOT NULL DEFAULT '',
  basyx_auth_url               text NOT NULL DEFAULT '',
  basyx_client_id              text NOT NULL DEFAULT '',
  basyx_client_secret_key_name text NOT NULL DEFAULT '',
  participant_domain           text NOT NULL DEFAULT '',
  participant_edc_domain       text NOT NULL DEFAULT '',
  participant_did              text NOT NULL DEFAULT '',
  issuer_did                   text NOT NULL DEFAULT '',
  participant_key              text NOT NULL DEFAULT '',
  updated_at                   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contract_agreements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id          text NOT NULL,
  transfer_type         text NOT NULL,
  asset_id              text NOT NULL,
  contract_agreement_id text NOT NULL,
  counter_party_address text NOT NULL,
  connector_id          text NOT NULL,
  state                 text NOT NULL,
  description           text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS credential_request_templates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  content    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

export async function bootstrapSchema(pool: Pool): Promise<void> {
  await pool.query(DDL);
}
