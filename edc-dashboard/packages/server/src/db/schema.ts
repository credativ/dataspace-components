// SPDX-License-Identifier: Apache-2.0

import { sql } from 'drizzle-orm';
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Single-row application settings: BaSyx config plus the IdentityHub/participant
 * config the participant-seeder previously persisted to an env file.
 * The `id` is pinned to a fixed value so there is always at most one row.
 */
export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey().default('singleton'),
  basyxServerUrl: text('basyx_server_url').notNull().default(''),
  basyxAuthUrl: text('basyx_auth_url').notNull().default(''),
  basyxClientId: text('basyx_client_id').notNull().default(''),
  basyxClientSecretKeyName: text('basyx_client_secret_key_name').notNull().default(''),
  participantDomain: text('participant_domain').notNull().default(''),
  participantEdcDomain: text('participant_edc_domain').notNull().default(''),
  participantDid: text('participant_did').notNull().default(''),
  issuerDid: text('issuer_did').notNull().default(''),
  participantKey: text('participant_key').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Locally-cached finalized contract agreements (a convenience cache, not a source of truth). */
export const contractAgreements = pgTable('contract_agreements', {
  id: uuid('id').primaryKey().defaultRandom(),
  agreementId: text('agreement_id').notNull(),
  transferType: text('transfer_type').notNull(),
  assetId: text('asset_id').notNull(),
  contractAgreementId: text('contract_agreement_id').notNull(),
  counterPartyAddress: text('counter_party_address').notNull(),
  connectorId: text('connector_id').notNull(),
  state: text('state').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Credential-request templates — DB-backed replacement for definitions/requests/*.json. */
export const credentialRequestTemplates = pgTable('credential_request_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  content: jsonb('content').notNull().$type<Record<string, unknown>>().default(sql`'{}'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type UserRow = typeof users.$inferSelect;
export type AppSettingsRow = typeof appSettings.$inferSelect;
export type ContractAgreementRow = typeof contractAgreements.$inferSelect;
export type CredentialRequestTemplateRow = typeof credentialRequestTemplates.$inferSelect;
