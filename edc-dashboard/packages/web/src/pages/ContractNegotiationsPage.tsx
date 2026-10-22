// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Group, Modal, Stack, Text, Textarea, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertTriangle, IconBan, IconRefresh } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { edcId, toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

/** Semantic badge color for an EDC contract-negotiation state. */
function stateColor(state: string): string {
  if (/FINALIZED|AGREED|VERIFIED|ACCEPTED/i.test(state)) return 'green';
  if (/TERMINATED|ERROR/i.test(state)) return 'red';
  if (/REQUESTED|OFFERED/i.test(state)) return 'blue';
  return 'gray';
}

function stateOf(n: EdcRecord): string {
  return String(n['state'] ?? n['edc:state'] ?? 'UNKNOWN');
}

function counterParty(n: EdcRecord): string {
  return String(n['counterPartyId'] ?? n['counterPartyAddress'] ?? '');
}

function updatedAt(n: EdcRecord): string {
  // Negotiations expose createdAt; some builds also carry stateTimestamp/updatedAt.
  const ts = n['stateTimestamp'] ?? n['edc:stateTimestamp'] ?? n['updatedAt'] ?? n['createdAt'];
  if (typeof ts !== 'number') return '—';
  return `${new Date(ts).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function tsValue(n: EdcRecord): number {
  return Number(n['stateTimestamp'] ?? n['updatedAt'] ?? n['createdAt'] ?? 0);
}

const canTerminate = (s: string) => !/FINALIZED|TERMINATED/i.test(s);

function negotiationDetailFields(n: EdcRecord): DetailField[] {
  const type = String(n['type'] ?? '—');
  const state = stateOf(n);
  const err = n['errorDetail'] ?? n['edc:errorDetail'];
  return [
    { label: 'Negotiation @id', value: <CopyId value={edcId(n)} />, full: true },
    { label: 'Type', value: <Badge variant="light" color={type === 'CONSUMER' ? 'blue' : 'grape'} style={{ textTransform: 'none' }}>{type}</Badge> },
    { label: 'State', value: <Badge variant="light" color={stateColor(state)}>{state}</Badge> },
    { label: 'Counter-party id', value: <CopyId value={String(n['counterPartyId'] ?? '')} />, full: true },
    { label: 'Counter-party address', value: String(n['counterPartyAddress'] ?? ''), full: true },
    { label: 'Agreement id', value: <CopyId value={String(n['contractAgreementId'] ?? '')} />, full: true },
    { label: 'Protocol', value: String(n['protocol'] ?? '') },
    { label: 'Updated (UTC)', value: updatedAt(n) },
    ...(err ? [{ label: 'Error detail', value: String(err), full: true }] : []),
  ];
}

export function ContractNegotiationsPage() {
  // Live view — poll every 5s so states advance without a manual refresh.
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['contract-negotiations'],
    queryFn: edcApi.contractNegotiations,
    refetchInterval: 5000,
  });
  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [pending, setPending] = useState<EdcRecord | null>(null);
  const [reason, setReason] = useState('');
  const [actionOpened, { open: openAction, close: closeAction }] = useDisclosure(false);

  const terminate = useMutation({
    mutationFn: () => edcApi.terminateNegotiation(edcId(pending!), reason),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess(res.message ?? 'Negotiation terminated');
        closeAction();
        void refetch();
      } else {
        notifyError(res.message ?? 'Failed to terminate negotiation');
      }
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const negotiations = toArray(data?.data);
  const asConsumer = negotiations.filter((n) => String(n['type'] ?? '') === 'CONSUMER');
  const asProvider = negotiations.filter((n) => String(n['type'] ?? '') === 'PROVIDER');

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: 'Negotiation @id', sortValue: edcId, render: (n) => <CopyId value={edcId(n)} /> },
    {
      key: 'state',
      header: 'State',
      sortValue: stateOf,
      render: (n) => {
        const state = stateOf(n);
        const err = n['errorDetail'] ?? n['edc:errorDetail'];
        const badge = (
          <Badge color={stateColor(state)} variant="light" leftSection={err ? <IconAlertTriangle size={12} /> : undefined}>
            {state}
          </Badge>
        );
        return err ? (
          <Tooltip label={String(err)} multiline maw={320} withArrow>{badge}</Tooltip>
        ) : (
          badge
        );
      },
    },
    { key: 'counterParty', header: 'Counter-party', sortValue: counterParty, render: (n) => <CopyId value={counterParty(n)} /> },
    { key: 'agreement', header: 'Agreement', sortValue: (n) => String(n['contractAgreementId'] ?? ''), render: (n) => String(n['contractAgreementId'] ?? '—') },
    { key: 'updated', header: 'Updated (UTC)', sortValue: tsValue, render: updatedAt },
    {
      key: 'actions',
      header: '',
      width: 140,
      render: (n) => {
        if (!canTerminate(stateOf(n))) return null;
        return (
          <Group justify="flex-end" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" variant="light" color="red" leftSection={<IconBan size={14} />} onClick={() => { setPending(n); setReason(''); openAction(); }}>
              Terminate
            </Button>
          </Group>
        );
      },
    },
  ];

  const renderTable = (rows: EdcRecord[], emptyMsg: string) => (
    <DataTable
      data={rows}
      columns={columns}
      loading={isLoading}
      error={error}
      getRowKey={(n) => edcId(n)}
      searchText={(n) => `${edcId(n)} ${stateOf(n)} ${counterParty(n)} ${String(n['contractAgreementId'] ?? '')}`}
      searchPlaceholder="Search negotiations…"
      emptyTitle="No contract negotiations"
      emptyMessage={emptyMsg}
      onRowClick={(n) => { setDetail(n); open(); }}
    />
  );

  return (
    <Stack>
      <PageHeader
        title="Contract Negotiations"
        description="Live contract negotiations on this connector, split by this connector's role. Click a row for the details."
        actions={
          <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Stack gap="xs">
        <Group gap="xs">
          <Title order={5}>As Consumer</Title>
          <Badge variant="light" color="blue">{asConsumer.length}</Badge>
        </Group>
        <Text size="sm" c="dimmed">Negotiations this connector initiated against a provider.</Text>
        {renderTable(asConsumer, 'This connector has not initiated any negotiations yet. Negotiate from the Catalog.')}
      </Stack>

      <Stack gap="xs">
        <Group gap="xs">
          <Title order={5}>As Provider</Title>
          <Badge variant="light" color="grape">{asProvider.length}</Badge>
        </Group>
        <Text size="sm" c="dimmed">Negotiations a consumer initiated against this connector.</Text>
        {renderTable(asProvider, 'No consumer has negotiated with this connector yet.')}
      </Stack>

      <Modal opened={opened} onClose={close} title="Contract negotiation details" size="lg">
        {detail && <DetailView fields={negotiationDetailFields(detail)} raw={detail} />}
      </Modal>

      <Modal opened={actionOpened} onClose={closeAction} title="Terminate negotiation">
        {pending && (
          <Stack>
            <Text size="sm">
              Negotiation <b style={{ wordBreak: 'break-all' }}>{edcId(pending)}</b>
            </Text>
            <Text size="sm" c="dimmed">Ends this negotiation. It can no longer reach an agreement afterwards.</Text>
            <Textarea label="Reason" autosize minRows={2} value={reason} onChange={(e) => setReason(e.currentTarget.value)} placeholder="Optional reason recorded on the connector" />
            <Group justify="flex-end">
              <Button variant="default" onClick={closeAction}>
                Cancel
              </Button>
              <Button color="red" loading={terminate.isPending} onClick={() => terminate.mutate()}>
                Confirm terminate
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
