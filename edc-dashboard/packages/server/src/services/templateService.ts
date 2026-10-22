// SPDX-License-Identifier: Apache-2.0

import type { CredentialRequestTemplateDto, CredentialRequestTemplateInput } from '@edc-dashboard/shared';
import { asc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { credentialRequestTemplates, type CredentialRequestTemplateRow } from '../db/schema.js';

function toDto(row: CredentialRequestTemplateRow): CredentialRequestTemplateDto {
  return {
    id: row.id,
    name: row.name,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTemplates(): Promise<CredentialRequestTemplateDto[]> {
  const rows = await db.select().from(credentialRequestTemplates).orderBy(asc(credentialRequestTemplates.name));
  return rows.map(toDto);
}

/** Upsert by filename (mirrors the seeder's PUT-by-filename semantics). */
export async function saveTemplate(input: CredentialRequestTemplateInput): Promise<CredentialRequestTemplateDto> {
  const [row] = await db
    .insert(credentialRequestTemplates)
    .values({ name: input.name, content: input.content })
    .onConflictDoUpdate({
      target: credentialRequestTemplates.name,
      set: { content: input.content, updatedAt: new Date() },
    })
    .returning();
  return toDto(row!);
}

export async function deleteTemplate(name: string): Promise<boolean> {
  const rows = await db
    .delete(credentialRequestTemplates)
    .where(eq(credentialRequestTemplates.name, name))
    .returning({ id: credentialRequestTemplates.id });
  return rows.length > 0;
}
