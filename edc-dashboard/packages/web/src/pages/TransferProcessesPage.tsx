// SPDX-License-Identifier: Apache-2.0

import { Alert, Badge, Button, Group, Modal, Stack, Text, Textarea, Title, Tooltip } from '@mantine/core';
import { useDisclosure, useDocumentVisibility } from '@mantine/hooks';
import { IconAlertTriangle, IconBan, IconPlayerPause, IconPlayerPlay, IconServerOff } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { TransferAction } from '@edc-dashboard/shared';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { LastUpdated, RefreshControls } from '../components/RefreshControls';
import { edcId, toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

const canSuspend = (s: string) => /STARTED/i.test(s);
const canResume = (s: string) => /SUSPENDED/i.test(s);
const canTerminate = (s: string) => !/TERMINATED|COMPLETED|DEPROVISION/i.test(s);
const canDeprovision = (s: string) => /COMPLETED|TERMINATED/i.test(s);

const ACTION_HELP: Record<TransferAction, string> = {
  terminate: 'Ends this transfer. It can no longer deliver data afterwards.',
  suspend: 'Pauses this active transfer. Resume it later to continue.',
  resume: 'Resumes this suspended transfer.',
  deprovision: 'Releases the resources provisioned for this transfer.',
};

/** Semantic badge color for an EDC transfer-process state. */
function stateColor(state: string): string {
  if (/STARTED|COMPLETED|FINALIZED/i.test(state)) return 'green';
  if (/TERMINATED|ERROR|FAILED/i.test(state)) return 'red';
  if (/SUSPENDED/i.test(state)) return 'yellow';
  return 'gray';
}

function stateOf(t: EdcRecord): string {
  return String(t['state'] ?? t['edc:state'] ?? 'UNKNOWN');
}

function updatedAt(t: EdcRecord): string {
  const ts = t['stateTimestamp'] ?? t['edc:stateTimestamp'];
  if (typeof ts !== 'number') return '—';
  return `${new Date(ts).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function transferDetailFields(t: EdcRecord): DetailField[] {
  const type = String(t['type'] ?? '—');
  const state = stateOf(t);
  const err = t['errorDetail'] ?? t['edc:errorDetail'];
  return [
    { label: 'Transfer @id', value: <CopyId value={edcId(t)} />, full: true },
    { label: 'Type', value: <Badge variant="light" color={type === 'CONSUMER' ? 'blue' : 'grape'} style={{ textTransform: 'none' }}>{type}</Badge> },
    { label: 'State', value: <Badge variant="light" color={stateColor(state)}>{state}</Badge> },
    { label: 'Transfer type', value: String(t['transferType'] ?? '') },
    { label: 'Asset', value: String(t['assetId'] ?? '') },
    { label: 'Contract', value: <CopyId value={String(t['contractId'] ?? '')} />, full: true },
    { label: 'Updated (UTC)', value: updatedAt(t) },
    ...(err ? [{ label: 'Error detail', value: String(err), full: true }] : []),
  ];
}

export function TransferProcessesPage() {
  const [paused, setPaused] = useState(false);
  const visibility = useDocumentVisibility();
  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['transfer-processes'],
    queryFn: edcApi.transferProcesses,
    refetchInterval: !paused && visibility === 'visible' ? 5000 : false,
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [pending, setPending] = useState<{ t: EdcRecord; action: TransferAction } | null>(null);
  const [reason, setReason] = useState('');
  const [actionOpened, { open: openAction, close: closeAction }] = useDisclosure(false);

  const startAction = (t: EdcRecord, action: TransferAction) => {
    setPending({ t, action });
    setReason('');
    openAction();
  };

  const act = useMutation({
    mutationFn: () => edcApi.transferAction(edcId(pending!.t), pending!.action, reason),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess(res.message ?? 'Action requested');
        closeAction();
        void refetch();
      } else {
        notifyError(res.message ?? 'Action failed');
      }
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const transfers = toArray(data?.data);
  const detail = transfers.find((transfer) => edcId(transfer) === detailId);
  // Split by this connector's role in each transfer (EDC sets type CONSUMER/PROVIDER).
  const asConsumer = transfers.filter((t) => String(t['type'] ?? '') === 'CONSUMER');
  const asProvider = transfers.filter((t) => String(t['type'] ?? '') === 'PROVIDER');

  // Columns without the Type column — the section already conveys the role.
  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: 'Transfer @id', minWidth: 220, sortValue: edcId, render: (t) => <CopyId value={edcId(t)} truncate /> },
    {
      key: 'state',
      header: 'State',
      minWidth: 150,
      sortValue: stateOf,
      render: (t) => {
        const state = stateOf(t);
        const err = t['errorDetail'] ?? t['edc:errorDetail'];
        const badge = (
          <Badge style={{ maxWidth: 'none', flexShrink: 0 }} color={stateColor(state)} variant="light" leftSection={err ? <IconAlertTriangle size={12} /> : undefined}>
            {state}
          </Badge>
        );
        return err ? (
          <Tooltip label={String(err)} multiline maw={320} withArrow>
            {badge}
          </Tooltip>
        ) : (
          badge
        );
      },
    },
    { key: 'transferType', header: 'Transfer type', minWidth: 130, sortValue: (t) => String(t['transferType'] ?? ''), render: (t) => String(t['transferType'] ?? '—') },
    { key: 'assetId', header: 'Asset', minWidth: 220, sortValue: (t) => String(t['assetId'] ?? ''), render: (t) => <CopyId value={String(t['assetId'] ?? '')} truncate /> },
    { key: 'updated', header: 'Updated (UTC)', minWidth: 170, sortValue: (t) => Number(t['stateTimestamp'] ?? 0), render: updatedAt },
    {
      key: 'actions',
      header: '',
      minWidth: 230,
      render: (t) => {
        const s = stateOf(t);
        return (
          <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
            {canSuspend(s) && (
              <Button size="xs" variant="light" color="yellow" leftSection={<IconPlayerPause size={14} />} onClick={() => startAction(t, 'suspend')}>
                Suspend
              </Button>
            )}
            {canResume(s) && (
              <Button size="xs" variant="light" color="green" leftSection={<IconPlayerPlay size={14} />} onClick={() => startAction(t, 'resume')}>
                Resume
              </Button>
            )}
            {canDeprovision(s) && (
              <Button size="xs" variant="light" color="gray" leftSection={<IconServerOff size={14} />} onClick={() => startAction(t, 'deprovision')}>
                Deprovision
              </Button>
            )}
            {canTerminate(s) && (
              <Button size="xs" variant="light" color="red" leftSection={<IconBan size={14} />} onClick={() => startAction(t, 'terminate')}>
                Terminate
              </Button>
            )}
          </Group>
        );
      },
    },
  ];

  const renderTable = (rows: EdcRecord[], emptyMsg: string) => (
    <DataTable
      minWidth={1120}
      data={rows}
      columns={columns}
      loading={isLoading}
      error={error}
      getRowKey={(t) => edcId(t)}
      searchText={(t) => `${edcId(t)} ${stateOf(t)} ${String(t['assetId'] ?? '')} ${String(t['transferType'] ?? '')}`}
      searchPlaceholder="Search transfers…"
      emptyTitle="No transfer processes"
      emptyMessage={emptyMsg}
      onRowClick={(t) => { setDetailId(edcId(t)); open(); }}
    />
  );

  return (
    <Stack>
      <PageHeader
        title="Transfer Processes"
        description="Live transfer processes on this connector, split by this connector's role. Click a row for the details."
        actions={
          <RefreshControls seconds={5} paused={paused} onToggle={() => setPaused((value) => !value)} onRefresh={() => void refetch()} fetching={isFetching} />
        }
      />

      <LastUpdated at={dataUpdatedAt} />
      <Stack gap="xs">
        <Group gap="xs">
          <Title order={5}>As Consumer</Title>
          <Badge variant="light" color="blue">{data ? asConsumer.length : '—'}</Badge>
        </Group>
        <Text size="sm" c="dimmed">Transfers where this connector pulls/receives data from a provider.</Text>
        {renderTable(asConsumer, 'This connector has not started any transfers as a consumer yet.')}
      </Stack>

      <Stack gap="xs">
        <Group gap="xs">
          <Title order={5}>As Provider</Title>
          <Badge variant="light" color="grape">{data ? asProvider.length : '—'}</Badge>
        </Group>
        <Text size="sm" c="dimmed">Transfers where this connector serves data to a consumer.</Text>
        {renderTable(asProvider, 'No consumer has run a transfer against this connector yet.')}
      </Stack>

      <Modal opened={opened} onClose={close} title="Transfer process details" size="lg">
        {error && <Alert color="yellow" mb="md">Refresh failed. These details may be out of date.</Alert>}
        {detail ? <DetailView fields={transferDetailFields(detail)} raw={detail} /> : <Text>This transfer is no longer in the loaded results.</Text>}
      </Modal>

      <Modal
        opened={actionOpened}
        onClose={closeAction}
        title={pending ? `${pending.action.charAt(0).toUpperCase()}${pending.action.slice(1)} transfer` : ''}
      >
        {pending && (
          <Stack>
            <Text size="sm">
              Transfer <b style={{ wordBreak: 'break-all' }}>{edcId(pending.t)}</b>
            </Text>
            <Text size="sm" c="dimmed">{ACTION_HELP[pending.action]}</Text>
            {(pending.action === 'terminate' || pending.action === 'suspend') && (
              <Textarea
                label="Reason"
                autosize
                minRows={2}
                value={reason}
                onChange={(e) => setReason(e.currentTarget.value)}
                placeholder="Optional reason recorded on the connector"
              />
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={closeAction}>
                Cancel
              </Button>
              <Button color={pending.action === 'terminate' ? 'red' : undefined} loading={act.isPending} onClick={() => act.mutate()}>
                Confirm {pending.action}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
