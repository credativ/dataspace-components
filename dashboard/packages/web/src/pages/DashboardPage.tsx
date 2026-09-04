import { Alert, Button, Card, Group, Modal, SimpleGrid, Skeleton, Stack, Text, Title, useComputedColorScheme } from '@mantine/core';
import { BarChart, DonutChart } from '@mantine/charts';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowRight, IconArrowUpRight, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { edcApi } from '../api';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { assetDetailFields } from '../lib/detailFields';
import { assetType, edcId, edcProps, toArray, type EdcRecord } from '../lib/edc';
import { PRIMARY_HUE, transferStateColor } from '../lib/palette';

/** A KPI tile that links to the resource's detail/list page. */
function StatCard({ label, value, to }: { label: string; value: number | null; to: string }) {
  return (
    <Card withBorder padding="lg" component={Link} to={to} style={{ cursor: 'pointer' }}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Text size="sm" c="dimmed">
          {label}
        </Text>
        <IconArrowUpRight size={16} style={{ opacity: 0.4 }} />
      </Group>
      <Text fw={700} size="xl">
        {value ?? '—'}
      </Text>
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
  const metricsQ = useQuery({ queryKey: ['metrics'], queryFn: edcApi.metrics });
  const assetsQ = useQuery({ queryKey: ['assets'], queryFn: edcApi.assets });
  const assets = toArray(assetsQ.data);
  const m = metricsQ.data;

  const kpiData = m
    ? [
        { metric: 'Assets', count: m.assets ?? 0 },
        { metric: 'Policies', count: m.policies ?? 0 },
        { metric: 'Contracts', count: m.contracts ?? 0 },
        { metric: 'Agreements', count: m.agreements ?? 0 },
      ]
    : [];

  const transferData = m
    ? Object.entries(m.transferStatuses).map(([state, count]) => ({
        name: state,
        value: count,
        color: transferStateColor(state, scheme),
      }))
    : [];

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: 'ID', sortValue: (a) => edcId(a), render: (a) => <span style={{ wordBreak: 'break-all' }}>{edcId(a)}</span> },
    { key: 'name', header: 'Name', sortValue: (a) => String(edcProps(a)['name'] ?? ''), render: (a) => String(edcProps(a)['name'] ?? '') },
    { key: 'asset_type', header: 'Asset Type', sortValue: assetType, render: assetType },
    { key: 'idShort', header: 'idShort', render: (a) => String(edcProps(a)['idShort'] ?? '') },
  ];

  return (
    <Stack>
      <PageHeader title="Dashboard" description="Overview of the connector's resources and transfers." />

      {metricsQ.isError && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Failed to load metrics">
          The connector's management API could not be reached.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 2, md: 4 }}>
        {metricsQ.isLoading
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={86} radius="md" />)
          : (
              <>
                <StatCard label="Assets" value={m?.assets ?? null} to="/assets" />
                <StatCard label="Policies" value={m?.policies ?? null} to="/policies" />
                <StatCard label="Contract Definitions" value={m?.contracts ?? null} to="/contracts" />
                <StatCard label="Agreements" value={m?.agreements ?? null} to="/contract-agreements" />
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
          ) : (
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
            <Title order={5}>Transfer Processes ({m?.transferTotal ?? 0})</Title>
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
          ) : transferData.length === 0 ? (
            <Text c="dimmed">No transfer processes.</Text>
          ) : (
            <Group align="center" wrap="nowrap" gap="xl">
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
                <DonutChart data={transferData} withTooltip chartLabel={String(m?.transferTotal ?? 0)} size={160} thickness={26} />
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
        toolbar={
          <Button
            size="xs"
            variant="light"
            leftSection={<IconRefresh size={14} />}
            onClick={() => void assetsQ.refetch()}
            loading={assetsQ.isFetching}
          >
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Asset details" size="lg">
        {detail && <DetailView fields={assetDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
