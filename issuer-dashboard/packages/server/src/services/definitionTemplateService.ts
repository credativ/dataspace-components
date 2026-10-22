// SPDX-License-Identifier: Apache-2.0

import type {
  DefinitionResourceType,
  DefinitionTemplateDto,
  DefinitionTemplateInput,
} from '@issuer-dashboard/shared';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { definitionTemplates, type DefinitionTemplateRow } from '../db/schema.js';

function toDto(row: DefinitionTemplateRow): DefinitionTemplateDto {
  return {
    id: row.id,
    resourceType: row.resourceType as DefinitionResourceType,
    name: row.name,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listTemplates(resourceType: DefinitionResourceType): Promise<DefinitionTemplateDto[]> {
  const rows = await db
    .select()
    .from(definitionTemplates)
    .where(eq(definitionTemplates.resourceType, resourceType))
    .orderBy(asc(definitionTemplates.name));
  return rows.map(toDto);
}

/** Upsert by (resourceType, name) — mirrors the seeder's PUT-by-filename semantics. */
export async function saveTemplate(input: DefinitionTemplateInput): Promise<DefinitionTemplateDto> {
  const [row] = await db
    .insert(definitionTemplates)
    .values({ resourceType: input.resourceType, name: input.name, content: input.content })
    .onConflictDoUpdate({
      target: [definitionTemplates.resourceType, definitionTemplates.name],
      set: { content: input.content, updatedAt: new Date() },
    })
    .returning();
  return toDto(row!);
}

export async function deleteTemplate(resourceType: DefinitionResourceType, name: string): Promise<boolean> {
  const rows = await db
    .delete(definitionTemplates)
    .where(and(eq(definitionTemplates.resourceType, resourceType), eq(definitionTemplates.name, name)))
    .returning({ id: definitionTemplates.id });
  return rows.length > 0;
}
