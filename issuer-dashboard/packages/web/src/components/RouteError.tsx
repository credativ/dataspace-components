// SPDX-License-Identifier: Apache-2.0

import { Button, Card, Code, Container, Group, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

/**
 * Router `errorElement`: catches render/loader errors in the routed subtree so an
 * uncaught exception shows a recoverable error card instead of a blank screen.
 */
export function RouteError() {
  const error = useRouteError();

  let title = 'Something went wrong';
  let detail: string;
  if (isRouteErrorResponse(error)) {
    title = `${error.status} ${error.statusText}`;
    detail = typeof error.data === 'string' ? error.data : JSON.stringify(error.data);
  } else if (error instanceof Error) {
    detail = error.message;
  } else {
    detail = String(error);
  }

  return (
    <Container size="sm" py="xl">
      <Card withBorder>
        <Stack>
          <Group gap="xs">
            <IconAlertTriangle color="var(--mantine-color-red-6)" />
            <Title order={4}>{title}</Title>
          </Group>
          <Text size="sm" c="dimmed">
            The dashboard hit an unexpected error while rendering this page. Reloading usually recovers it.
          </Text>
          {detail && <Code block>{detail}</Code>}
          <Group>
            <Button leftSection={<IconRefresh size={16} />} onClick={() => window.location.reload()}>
              Reload
            </Button>
          </Group>
        </Stack>
      </Card>
    </Container>
  );
}
