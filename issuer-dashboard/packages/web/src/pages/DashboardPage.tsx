// SPDX-License-Identifier: Apache-2.0

import { Alert, Card, Group, SimpleGrid, Skeleton, Stack, Text, ThemeIcon } from '@mantine/core';
import {
  IconAlertCircle,
  IconCertificate,
  IconClipboardCheck,
  IconId,
  IconLicense,
  IconUsers,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { configApi, issuerApi } from '../api';
import { PageHeader } from '../components/PageHeader';

interface Metric {
  label: string;
  to: string;
  icon: ReactNode;
  queryKey: string[];
  queryFn: () => Promise<unknown[]>;
}

const METRICS: Metric[] = [
  { label: 'Issuers', to: '/issuers', icon: <IconId size={22} />, queryKey: ['issuers'], queryFn: issuerApi.issuers },
  { label: 'Attestation Definitions', to: '/attestations', icon: <IconClipboardCheck size={22} />, queryKey: ['attestations'], queryFn: issuerApi.attestations },
  { label: 'Credential Definitions', to: '/credential-definitions', icon: <IconLicense size={22} />, queryKey: ['credential-definitions'], queryFn: issuerApi.credentialDefinitions },
  { label: 'Holders', to: '/holders', icon: <IconUsers size={22} />, queryKey: ['holders'], queryFn: issuerApi.holders },
  { label: 'Issued Credentials', to: '/issued-credentials', icon: <IconCertificate size={22} />, queryKey: ['issued-credentials'], queryFn: issuerApi.issuedCredentials },
];

function MetricCard({ metric, enabled }: { metric: Metric; enabled: boolean }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: metric.queryKey,
    queryFn: metric.queryFn,
    enabled,
  });
  const count = Array.isArray(data) ? data.length : null;
  return (
    <Card component={Link} to={metric.to} style={{ textDecoration: 'none' }}>
      <Group justify="space-between" wrap="nowrap">
        <Stack gap={2}>
          <Text size="sm" c="dimmed">
            {metric.label}
          </Text>
          {!enabled ? (
            <Text size="xl" fw={700} c="dimmed">—</Text>
          ) : isLoading ? (
            <Skeleton height={28} width={48} />
          ) : isError ? (
            <Text size="sm" c="red">error</Text>
          ) : (
            <Text size="xl" fw={700}>{count}</Text>
          )}
        </Stack>
        <ThemeIcon variant="light" size={44} radius="md" color="credativ">
          {metric.icon}
        </ThemeIcon>
      </Group>
    </Card>
  );
}

export function DashboardPage() {
  const { data: config } = useQuery({ queryKey: ['config'], queryFn: configApi.get });
  const configured = Boolean(config?.issuerDomain && config?.issuerKeySet);

  return (
    <Stack>
      <PageHeader title="Dashboard" description="Overview of the Issuer Service resources." />

      {config && !configured && (
        <Alert color="yellow" icon={<IconAlertCircle size={18} />} title="Issuer Service not fully configured">
          Set the issuer domain and API key on the{' '}
          <Text span component={Link} to="/config" fw={600}>
            Issuer Config
          </Text>{' '}
          page to load data.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {METRICS.map((m) => (
          <MetricCard key={m.label} metric={m} enabled={configured} />
        ))}
      </SimpleGrid>
    </Stack>
  );
}
