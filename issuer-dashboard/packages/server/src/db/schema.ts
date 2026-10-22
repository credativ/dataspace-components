// SPDX-License-Identifier: Apache-2.0

import { sql } from 'drizzle-orm';
import { jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Single-row application settings: the Issuer Service connection config the
 * FastAPI seeder previously persisted to an env file. The `id` is pinned to a
 * fixed value so there is always at most one row.
 */
export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey().default('singleton'),
  issuerDomain: text('issuer_domain').notNull().default(''),
  issuerAdminDomain: text('issuer_admin_domain').notNull().default(''),
  issuerDid: text('issuer_did').notNull().default(''),
  issuerKey: text('issuer_key').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Reusable JSON definition templates — DB-backed replacement for the seeder's
 * on-disk definitions/<resourceType>/*.json files. Unique per (resourceType, name).
 */
export const definitionTemplates = pgTable(
  'definition_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resourceType: text('resource_type').notNull(),
    name: text('name').notNull(),
    content: jsonb('content').notNull().$type<Record<string, unknown>>().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    resourceName: unique('definition_templates_resource_name_unique').on(t.resourceType, t.name),
  }),
);

export type UserRow = typeof users.$inferSelect;
export type AppSettingsRow = typeof appSettings.$inferSelect;
export type DefinitionTemplateRow = typeof definitionTemplates.$inferSelect;
