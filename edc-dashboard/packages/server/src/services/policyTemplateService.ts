// SPDX-License-Identifier: Apache-2.0

import type { PolicyTemplateDto } from '@edc-dashboard/shared';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.js';

const PLACEHOLDER_RE = /\$\{([A-Z0-9_]+)\}/g;

function extractPlaceholders(content: string): string[] {
  const found = new Set<string>();
  for (const m of content.matchAll(PLACEHOLDER_RE)) found.add(m[1]!);
  return [...found].sort();
}

/** List all *.json policy templates from the configured directory. */
export function listPolicyTemplates(): PolicyTemplateDto[] {
  const dir = env.policyTemplatesDir;
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return []; // directory missing → no templates
  }
  const templates: PolicyTemplateDto[] = [];
  for (const file of files.sort()) {
    try {
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      templates.push({ name: file, content, placeholders: extractPlaceholders(content) });
    } catch {
      // skip unreadable files
    }
  }
  return templates;
}

/**
 * Render a template by substituting its ${KEY} placeholders with the given
 * values. Unknown placeholders are left intact so the operator notices them.
 */
export function renderPolicyTemplate(name: string, values: Record<string, string>): string | null {
  // Guard against path traversal — only a plain file name within the dir.
  if (name.includes('/') || name.includes('..')) return null;
  const filePath = path.join(env.policyTemplatesDir, name);
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  return content.replace(PLACEHOLDER_RE, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : whole,
  );
}
