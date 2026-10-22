// SPDX-License-Identifier: Apache-2.0

import { ActionIcon, CopyButton, Group, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';

/** Middle-truncate a long id (`did:web:host...abcd1234`) so both the distinguishing
 *  prefix (scheme/host) and suffix (uuid tail) stay visible at a fixed width. */
function middleTruncate(value: string, head = 12, tail = 8): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

interface CopyIdProps {
  value: string;
  /** In tables, render a single-line, middle-truncated id (full value on hover)
   *  so rows keep a constant height and stay scannable. Detail views omit this
   *  and let the full id wrap. */
  truncate?: boolean;
}

/** Monospace id with a copy button. Wraps long values by default; `truncate`
 *  keeps it to one line for dense table rows. */
export function CopyId({ value, truncate = false }: CopyIdProps) {
  if (!value) return <Text c="dimmed">{'—'}</Text>;

  const copyButton = (
    <CopyButton value={value}>
      {({ copied, copy }) => (
        <Tooltip label={copied ? 'Copied' : 'Copy'} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={copied ? 'Copied ID' : `Copy ID ${value}`}
            onClick={(e) => {
              e.stopPropagation();
              copy();
            }}
          >
            {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
          </ActionIcon>
        </Tooltip>
      )}
    </CopyButton>
  );

  if (truncate) {
    return (
      <Group gap={4} wrap="nowrap" align="center">
        <Tooltip label={value} withArrow multiline maw={480} events={{ hover: true, focus: true, touch: true }}>
          <Text tabIndex={0} size="sm" ff="monospace" style={{ whiteSpace: 'nowrap' }}>
            {middleTruncate(value)}
          </Text>
        </Tooltip>
        {copyButton}
      </Group>
    );
  }

  return (
    <Group gap={4} wrap="nowrap" align="center">
      <Text size="sm" ff="monospace" style={{ wordBreak: 'break-all' }}>
        {value}
      </Text>
      {copyButton}
    </Group>
  );
}
