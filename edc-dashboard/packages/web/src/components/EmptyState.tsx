// SPDX-License-Identifier: Apache-2.0

import { Center, Stack, Text, ThemeIcon } from '@mantine/core';
import { IconInbox } from '@tabler/icons-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  title?: string;
  message?: string;
  icon?: ReactNode;
  action?: ReactNode;
}

/** Friendly empty-state placeholder for lists/panels with no data. */
export function EmptyState({ title = 'Nothing here yet', message, icon, action }: EmptyStateProps) {
  return (
    <Center py="xl">
      <Stack align="center" gap="xs">
        <ThemeIcon variant="light" color="gray" size={48} radius="xl">
          {icon ?? <IconInbox size={26} />}
        </ThemeIcon>
        <Text fw={600}>{title}</Text>
        {message && (
          <Text size="sm" c="dimmed" ta="center" maw={360}>
            {message}
          </Text>
        )}
        {action}
      </Stack>
    </Center>
  );
}
