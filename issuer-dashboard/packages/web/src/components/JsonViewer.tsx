// SPDX-License-Identifier: Apache-2.0

import { ActionIcon, Code, Collapse, CopyButton, Group, Paper, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCheck, IconChevronRight, IconCopy } from '@tabler/icons-react';

interface JsonViewerProps {
  value: unknown;
  label?: string;
  defaultOpen?: boolean;
  maxHeight?: number;
}

/** Collapsible JSON block with a copy button — replaces raw <Code> dumps. */
export function JsonViewer({ value, label = 'JSON', defaultOpen = true, maxHeight = 320 }: JsonViewerProps) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const [open, { toggle }] = useDisclosure(defaultOpen);

  return (
    <Paper withBorder radius="sm" p={0}>
      <Group justify="space-between" px="xs" py={4} wrap="nowrap">
        <UnstyledButton onClick={toggle} style={{ flex: 1 }}>
          <Group gap={4} wrap="nowrap">
            <IconChevronRight
              size={14}
              style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms' }}
            />
            <Text size="xs" fw={600} c="dimmed">
              {label}
            </Text>
          </Group>
        </UnstyledButton>
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? 'Copied' : 'Copy'} withArrow>
              <ActionIcon variant="subtle" color="gray" size="sm" onClick={copy}>
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
      <Collapse in={open}>
        <Code block style={{ maxHeight, overflow: 'auto', borderRadius: 0 }}>
          {text}
        </Code>
      </Collapse>
    </Paper>
  );
}
