// SPDX-License-Identifier: Apache-2.0

import { Accordion, Badge, Code, Group, Text } from '@mantine/core';
import type { RequestTrace } from '@edc-dashboard/shared';

/** Renders the upstream request/response traces returned by many EDC endpoints. */
export function RequestTraces({ traces }: { traces?: RequestTrace[] }) {
  if (!traces || traces.length === 0) return null;
  return (
    <Accordion variant="separated" mt="md">
      {traces.map((t, i) => (
        <Accordion.Item key={i} value={String(i)}>
          <Accordion.Control>
            <Group gap="xs">
              <Badge variant="light">{t.method}</Badge>
              <Badge color={t.responseStatus && t.responseStatus < 400 ? 'green' : 'red'}>
                {t.responseStatus ?? '—'}
              </Badge>
              <Text size="sm" style={{ wordBreak: 'break-all' }}>
                {t.url}
              </Text>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            {t.requestBody != null && (
              <>
                <Text size="xs" fw={700} mb={4}>
                  Request
                </Text>
                <Code block mb="sm">
                  {JSON.stringify(t.requestBody, null, 2)}
                </Code>
              </>
            )}
            <Text size="xs" fw={700} mb={4}>
              Response
            </Text>
            <Code block>{JSON.stringify(t.responseData, null, 2)}</Code>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}
