// SPDX-License-Identifier: Apache-2.0

import { Alert, Badge, Button, Card, Group, Modal, SimpleGrid, Skeleton, Stack, Text, ThemeIcon, Title, useComputedColorScheme } from '@mantine/core';
import { BarChart, DonutChart } from '@mantine/charts';
import { useDisclosure, useDocumentVisibility } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowRight, IconArrowUpRight, IconServer2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { edcApi, identityHubApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { LastUpdated, RefreshControls } from '../components/RefreshControls';
import type { MetricAvailability, MetricResource } from '@edc-dashboard/shared';
import { assetDetailFields } from '../lib/detailFields';
import { assetType, edcId, edcProps, toArray, type EdcRecord } from '../lib/edc';
import { PRIMARY_HUE, transferStateColor } from '../lib/palette';

/** A KPI tile that links to the resource's detail/list page. */
function StatCard({ label, value, to, availability, lastLoaded }: { label: string; value: number | null; to: string; availability?: MetricAvailability; lastLoaded: number }) {
  return (
    <Card withBorder padding="lg" component={Link} to={to} style={{ cursor: 'pointer' }}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Text size="sm" c="dimmed">
          {label}
        </Text>
        <IconArrowUpRight size={16} style={{ opacity: 0.4 }} />
      </Group>
      <Text fw={700} size={value === null ? 'sm' : 'xl'}>
        {value === null ? 'Unavailable' : `${value}${availability?.limitReached ? '+' : ''}`}
      </Text>
      <LastUpdated at={lastLoaded} label="Last loaded" />
      {availability && !availability.available && <Text size="xs" c="dimmed">Checked: {new Date(availability.checkedAt).toLocaleString()}</Text>}
    </Card>
  );
}

/**
 * Hero status strip: answers an operator's real first question on opening the
 * dashboard — "who am I in the dataspace, and can I reach my connector?" —
 * before any resource counts.
 */
function ConnectorStatus({ did, state, identityLoading, identityError }: { did: string; state: 'checking' | 'available' | 'partial' | 'unavailable'; identityLoading: boolean; identityError: boolean }) {
  const status =
    state === 'checking'
      ? { color: 'gray', label: 'Checking…' }
      : state === 'available'
        ? { color: 'green', label: 'Available' }
        : state === 'partial'
          ? { color: 'yellow', label: 'Partially available' }
          : { color: 'red', label: 'Unavailable' };
  return (
    <Card padding="lg">
      <Group justify="space-between" wrap="wrap" gap="md" align="center">
        <Group gap="sm" wrap="nowrap">
          <ThemeIcon variant="light" color={status.color} size={40} radius="md">
            <IconServer2 size={22} />
          </ThemeIcon>
          <div>
            <Text size="sm" c="dimmed">
              This connector
            </Text>
            {identityLoading ? <Text size="sm" c="dimmed">Loading identity…</Text> : identityError ? <Text size="sm" c="orange">Identity could not be loaded. Refresh to retry.</Text> : did ? (
              <CopyId value={did} truncate />
            ) : (
              <Text size="sm" c="dimmed">
                Identity not configured — set the participant DID under IdentityHub Config.
              </Text>
            )}
          </div>
        </Group>
        <Group gap="xs" wrap="wrap">
          <Text size="sm" c="dimmed">
            Connector data
          </Text>
          <Badge color={status.color} variant="light" size="lg">
            {status.label}
          </Badge>
        </Group>
      </Group>
    </Card>
  );
}

/** Bar-chart category → its resource detail page. */
const METRIC_PATH: Record<string, string> = {
  Assets: '/assets',
  Policies: '/policies',
  Contracts: '/contracts',
  Agreements: '/contract-agreements',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const scheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [paused, setPaused] = useState(false);
  const visibility = useDocumentVisibility();
  const refetchInterval = !paused && visibility === 'visible' ? 30000 : false;
  const metricsQ = useQuery({ queryKey: ['metrics'], queryFn: edcApi.metrics, refetchInterval });
  const assetsQ = useQuery({ queryKey: ['assets'], queryFn: edcApi.assets, refetchInterval });
  const configQ = useQuery({ queryKey: ['identityhub', 'config'], queryFn: identityHubApi.getConfig, retry: false, refetchInterval });
  const assets = toArray(assetsQ.data);
  const m = metricsQ.data;
  const [lastLoaded, setLastLoaded] = useState<Partial<Record<MetricResource, number>>>({});
  useEffect(() => {
    if (!m) return;
    setLastLoaded((previous) => {
      const next = { ...previous };
      for (const key of Object.keys(m.resources) as MetricResource[]) {
        if (m.resources[key].available) next[key] = Date.parse(m.resources[key].checkedAt);
      }
      return next;
    });
  }, [m]);
  const availableCount = Object.values(m?.resources ?? {}).filter((resource) => resource.available).length;
  const apiState = metricsQ.isLoading ? 'checking' : metricsQ.isError || availableCount === 0 ? 'unavailable' : availableCount === 5 ? 'available' : 'partial';
  const refresh = () => { void Promise.all([metricsQ.refetch(), assetsQ.refetch(), configQ.refetch()]); };
  const limited = Object.values(m?.resources ?? {}).some((resource) => resource.limitReached);
  const transferUnavailable = !m?.resources.transfers.available || m.transferStatuses === null;

  const kpiData = m
    ? [
        { metric: 'Assets', count: m.assets },
        { metric: 'Policies', count: m.policies },
        { metric: 'Contracts', count: m.contracts },
        { metric: 'Agreements', count: m.agreements },
      ].filter((entry) => entry.count !== null)
    : [];

  const transferData = m
    ? Object.entries(m.transferStatuses ?? {}).map(([state, count]) => ({
        name: state,
        value: count,
        color: transferStateColor(state, scheme),
      }))
    : [];

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: 'ID', sortValue: (a) => edcId(a), render: (a) => <CopyId value={edcId(a)} truncate /> },
    { key: 'name', header: 'Name', sortValue: (a) => String(edcProps(a)['name'] ?? ''), render: (a) => String(edcProps(a)['name'] ?? '') },
    { key: 'asset_type', header: 'Asset Type', sortValue: assetType, render: assetType },
    { key: 'idShort', header: 'idShort', render: (a) => String(edcProps(a)['idShort'] ?? '') },
  ];

  return (
    <Stack>
      <PageHeader title="Dashboard" description="Overview of the connector's resources and transfers."
        actions={<RefreshControls seconds={30} paused={paused} onToggle={() => setPaused((value) => !value)} onRefresh={refresh} fetching={metricsQ.isFetching || assetsQ.isFetching || configQ.isFetching} label="Refresh overview" />}
      />

      <ConnectorStatus did={configQ.data?.participantDid ?? ''} state={apiState} identityLoading={configQ.isLoading} identityError={configQ.isError} />

      {metricsQ.isError && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Failed to load metrics">
          Metrics could not be loaded. {m ? 'Displayed metrics may be out of date.' : 'Use Refresh overview to retry.'}
        </Alert>
      )}

      {!metricsQ.isError && (apiState === 'partial' || apiState === 'unavailable') && (
        <Alert color="yellow" title="Some connector data is unavailable">
          Unavailable resources could not be loaded. Use Refresh overview to retry.
        </Alert>
      )}
      {limited && <Text size="sm" c="dimmed">Counts marked + are lower bounds. Charts show the first 1,000 loaded records per resource.</Text>}
      <SimpleGrid cols={{ base: 2, md: 4 }}>
        {metricsQ.isLoading
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={86} radius="md" />)
          : (
              <>
                <StatCard label="Assets" lastLoaded={lastLoaded.assets ?? 0} availability={m?.resources.assets} value={m?.assets ?? null} to="/assets" />
                <StatCard label="Policies" lastLoaded={lastLoaded.policies ?? 0} availability={m?.resources.policies} value={m?.policies ?? null} to="/policies" />
                <StatCard label="Contract Definitions" lastLoaded={lastLoaded.contracts ?? 0} availability={m?.resources.contracts} value={m?.contracts ?? null} to="/contracts" />
                <StatCard label="Agreements" lastLoaded={lastLoaded.agreements ?? 0} availability={m?.resources.agreements} value={m?.agreements ?? null} to="/contract-agreements" />
              </>
            )}
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Card withBorder padding="lg">
          <Title order={5} mb="md">
            Resource counts
          </Title>
          {metricsQ.isLoading ? (
            <Skeleton height={240} radius="md" />
          ) : kpiData.length === 0 ? <Text c="dimmed">Resource counts unavailable.</Text> : (
            <>
              <BarChart
                h={240}
                data={kpiData}
                dataKey="metric"
                withTooltip
                gridAxis="y"
                barProps={{
                  radius: 4,
                  cursor: 'pointer',
                  onClick: (bar: { payload?: { metric?: string } }) => {
                    const path = bar?.payload?.metric ? METRIC_PATH[bar.payload.metric] : undefined;
                    if (path) navigate(path);
                  },
                }}
                series={[{ name: 'count', label: 'Count', color: PRIMARY_HUE[scheme] }]}
              />
              <Text size="xs" c="dimmed" mt={4}>
                Tip: click a bar to open its detail page.
              </Text>
            </>
          )}
        </Card>

        <Card withBorder padding="lg">
          <Group justify="space-between" mb="md">
            <Title order={5}>Transfer Processes {m?.transferTotal != null ? `(${m.transferTotal}${m.resources.transfers.limitReached ? '+' : ''})` : ''}</Title>
            <Button
              size="xs"
              variant="subtle"
              component={Link}
              to="/transfer-processes"
              rightSection={<IconArrowRight size={14} />}
            >
              View all
            </Button>
          </Group>
          {metricsQ.isLoading ? (
            <Skeleton height={160} circle />
          ) : transferUnavailable ? <Text c="dimmed">Transfer data unavailable.</Text> : transferData.length === 0 ? (
            <Text c="dimmed">No transfer processes.</Text>
          ) : (
            <Group align="center" wrap="wrap" gap="xl">
              <span
                role="button"
                tabIndex={0}
                aria-label="Open transfer processes"
                title="Open transfer processes"
                style={{ cursor: 'pointer', lineHeight: 0 }}
                onClick={() => navigate('/transfer-processes')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate('/transfer-processes');
                  }
                }}
              >
                <DonutChart data={transferData} withTooltip chartLabel={`${m?.transferTotal ?? ''}${m?.resources.transfers.limitReached ? '+' : ''}`} size={160} thickness={26} />
              </span>
              {/* Legend = secondary encoding so state identity is never color-alone. */}
              <Stack gap={6}>
                {transferData.map((d) => (
                  <Group key={d.name} gap={8} wrap="nowrap">
                    <span style={{ width: 12, height: 12, borderRadius: 3, background: d.color, flexShrink: 0 }} />
                    <Text size="sm">
                      {d.name}: <b>{d.value}</b>
                    </Text>
                  </Group>
                ))}
              </Stack>
            </Group>
          )}
          <LastUpdated at={lastLoaded.transfers ?? 0} label="Transfers last loaded" />
        </Card>
      </SimpleGrid>

      <DataTable
        data={assets}
        columns={columns}
        loading={assetsQ.isLoading}
        error={assetsQ.error}
        getRowKey={(a) => edcId(a)}
        searchText={(a) => `${edcId(a)} ${String(edcProps(a)['name'] ?? '')} ${String(edcProps(a)['idShort'] ?? '')}`}
        searchPlaceholder="Search assets…"
        emptyTitle="No assets"
        emptyMessage="Create an asset under Assets to expose data on this connector."
        onRowClick={(a) => { setDetail(a); open(); }}
        toolbar={<LastUpdated at={assetsQ.dataUpdatedAt} label="Assets last loaded" />}
        emptyAction={<Button component={Link} to="/assets/create">Create Asset</Button>}
      />

      <Modal opened={opened} onClose={close} title="Asset details" size="lg">
        {detail && <DetailView fields={assetDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
