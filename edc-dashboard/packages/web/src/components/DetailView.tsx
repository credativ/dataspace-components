// SPDX-License-Identifier: Apache-2.0

import { SimpleGrid, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { JsonViewer } from './JsonViewer';

export interface DetailField {
  label: string;
  value: ReactNode;
  /** Span the full grid width instead of a single column (for lists/long text). */
  full?: boolean;
}

interface DetailViewProps {
  fields: DetailField[];
  raw: unknown;
  rawLabel?: string;
}

/**
 * Standard detail-popup body: a structured key/value grid of the most relevant
 * fields, followed by the collapsible full record as JSON. Used inside every
 * list page's row-click detail modal so the "more info" view is consistent.
 */
export function DetailView({ fields, raw, rawLabel = 'Full record (JSON)' }: DetailViewProps) {
  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" verticalSpacing="sm">
        {fields.map((f) => (
          <div key={f.label} style={f.full ? { gridColumn: '1 / -1' } : undefined}>
            <Text size="xs" c="dimmed" mb={2}>
              {f.label}
            </Text>
            <div style={{ fontSize: 'var(--mantine-font-size-sm)', wordBreak: 'break-word' }}>
              {f.value === null || f.value === undefined || f.value === '' ? '—' : f.value}
            </div>
          </div>
        ))}
      </SimpleGrid>
      <JsonViewer value={raw} label={rawLabel} defaultOpen={false} maxHeight={400} />
    </Stack>
  );
}
