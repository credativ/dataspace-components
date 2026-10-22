// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Group, Modal, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconArrowsExchange, IconRefresh } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ApiResult } from '@edc-dashboard/shared';
import { edcApi, identityHubApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { TransferResult } from '../components/TransferResult';
import { toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

function agreementId(a: EdcRecord): string {
  return String(a['@id'] ?? a['id'] ?? '');
}

function signedAt(a: EdcRecord): string {
  const ts = a['contractSigningDate'];
  if (typeof ts !== 'number') return '—';
  return `${new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

/**
 * Derive a provider's DSP protocol address from its did:web identifier, e.g.
 * `did:web:participant-a.example.com` -> `https://participant-a.example.com/protocol`.
 * Colons after the host become path segments per the did:web spec. Best-effort
 * prefill — the operator can still edit it on the Transfer page.
 */
function providerProtocolAddress(did: string): string {
  if (!did.startsWith('did:web:')) return '';
  const parts = did.slice('did:web:'.length).split(':').map((p) => decodeURIComponent(p));
  return `https://${parts.join('/')}/protocol`;
}

/** Human-readable summary of the agreement's ODRL policy (open vs. constrained). */
function policySummary(a: EdcRecord): string {
  const policy = (a['policy'] ?? {}) as EdcRecord;
  const perm = policy['odrl:permission'];
  const permObj = (Array.isArray(perm) ? perm[0] : perm) as EdcRecord | undefined;
  const constraint = permObj?.['odrl:constraint'] as EdcRecord | undefined;
  const c = Array.isArray(constraint) ? (constraint[0] as EdcRecord) : constraint;
  if (!c) return 'open';
  const lo = c['odrl:leftOperand'];
  const left = typeof lo === 'object' && lo ? String((lo as EdcRecord)['@id']) : String(lo ?? '');
  const op = c['odrl:operator'];
  const oper = typeof op === 'object' && op ? String((op as EdcRecord)['@id']).replace('odrl:', '') : String(op ?? '');
  return `${left} ${oper} ${String(c['odrl:rightOperand'] ?? '')}`;
}

function policyBadge(a: EdcRecord) {
  const s = policySummary(a);
  return (
    <Badge variant="light" color={s === 'open' ? 'green' : 'blue'} style={{ textTransform: 'none' }}>
      {s}
    </Badge>
  );
}

function agreementDetailFields(a: EdcRecord): DetailField[] {
  return [
    { label: 'Agreement @id', value: <CopyId value={agreementId(a)} />, full: true },
    { label: 'Asset', value: String(a['assetId'] ?? '') },
    { label: 'Provider', value: <CopyId value={String(a['providerId'] ?? '')} />, full: true },
    { label: 'Consumer', value: <CopyId value={String(a['consumerId'] ?? '')} />, full: true },
    { label: 'Signed (UTC)', value: signedAt(a) },
    { label: 'Policy', value: policyBadge(a) },
  ];
}

export function ContractAgreementsPage() {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['contract-agreements'],
    queryFn: edcApi.contractAgreements,
  });
  // Our own participant DID — determines this connector's role in each agreement
  // (provider vs. consumer) and which ones it can pull (only as consumer).
  const { data: config } = useQuery({ queryKey: ['identityhub-config'], queryFn: identityHubApi.getConfig });
  const ownDid = config?.participantDid ?? '';

  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [detailOpened, { open: openDetail, close: closeDetail }] = useDisclosure(false);

  const [transferResult, setTransferResult] = useState<ApiResult | null>(null);
  const [transferOpened, { open: openTransfer, close: closeTransfer }] = useDisclosure(false);

  const transfer = useMutation({
    mutationFn: (a: EdcRecord) =>
      edcApi.startTransfer({
        connector: String(a['providerId'] ?? ''),
        counter_party: providerProtocolAddress(String(a['providerId'] ?? '')),
        contract_id: agreementId(a),
        asset_id: String(a['assetId'] ?? ''),
      }),
    onSuccess: (res) => {
      setTransferResult(res);
      openTransfer();
      if (res.status === 200) notifySuccess(res.message ?? 'Transfer started');
      else notifyError(res.message ?? 'Transfer failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const agreements = toArray(data?.data);
  // Split by this connector's role. An agreement can appear in both lists when
  // the connector is both provider and consumer (a self-agreement).
  const asProvider = ownDid ? agreements.filter((a) => String(a['providerId'] ?? '') === ownDid) : [];
  const asConsumer = ownDid ? agreements.filter((a) => String(a['consumerId'] ?? '') === ownDid) : [];
  const split = ownDid.length > 0;

  const idCol: Column<EdcRecord> = {
    key: 'id',
    header: 'Agreement @id',
    sortValue: agreementId,
    render: (a) => <CopyId value={agreementId(a)} truncate />,
  };
  const assetCol: Column<EdcRecord> = {
    key: 'assetId',
    header: 'Asset',
    sortValue: (a) => String(a['assetId'] ?? ''),
    render: (a) => String(a['assetId'] ?? ''),
  };
  const signedCol: Column<EdcRecord> = {
    key: 'signed',
    header: 'Signed (UTC)',
    sortValue: (a) => Number(a['contractSigningDate'] ?? 0),
    render: signedAt,
  };
  const policyCol: Column<EdcRecord> = { key: 'policy', header: 'Policy', render: policyBadge };

  const counterpartyCol = (key: 'providerId' | 'consumerId', header: string): Column<EdcRecord> => ({
    key,
    header,
    sortValue: (a) => String(a[key] ?? ''),
    render: (a) => <CopyId value={String(a[key] ?? '')} truncate />,
  });

  const transferCol: Column<EdcRecord> = {
    key: 'actions',
    header: '',
    width: 140,
    render: (a) => {
      const pullable = !ownDid || String(a['consumerId'] ?? '') === ownDid;
      const btn = (
        <Button
          size="xs"
          variant="light"
          leftSection={<IconArrowsExchange size={14} />}
          disabled={!pullable}
          loading={transfer.isPending && transfer.variables === a}
          onClick={(e) => {
            e.stopPropagation();
            transfer.mutate(a);
          }}
        >
          Transfer
        </Button>
      );
      return (
        <Group justify="flex-end" onClick={(e) => e.stopPropagation()}>
          {pullable ? btn : <Tooltip label="This connector is not the consumer of this agreement" withArrow>{btn}</Tooltip>}
        </Group>
      );
    },
  };

  // As consumer: counterparty is the provider + a transfer action. As provider:
  // counterparty is the consumer, no transfer (only the consumer pulls).
  const consumerColumns = [idCol, assetCol, counterpartyCol('providerId', 'Provider'), signedCol, policyCol, transferCol];
  const providerColumns = [idCol, assetCol, counterpartyCol('consumerId', 'Consumer'), signedCol, policyCol];
  const combinedColumns = [idCol, assetCol, counterpartyCol('consumerId', 'Consumer'), signedCol, policyCol, transferCol];

  const openDetailModal = (a: EdcRecord) => {
    setDetail(a);
    openDetail();
  };

  const renderTable = (rows: EdcRecord[], columns: Column<EdcRecord>[], emptyMsg: string) => (
    <DataTable
      data={rows}
      columns={columns}
      loading={isLoading}
      error={error}
      getRowKey={(a) => agreementId(a)}
      searchText={(a) => `${agreementId(a)} ${String(a['assetId'] ?? '')} ${String(a['consumerId'] ?? '')} ${String(a['providerId'] ?? '')}`}
      searchPlaceholder="Search agreements…"
      emptyTitle="No contract agreements"
      emptyMessage={emptyMsg}
      onRowClick={openDetailModal}
    />
  );

  return (
    <Stack>
      <PageHeader
        title="Connector Agreements"
        description="Live agreements read straight from the connector, split by this connector's role. Click a row for the full JSON."
        actions={
          <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      {split ? (
        <>
          <Stack gap="xs">
            <Group gap="xs">
              <Title order={5}>As Consumer</Title>
              <Badge variant="light" color="blue">
                {asConsumer.length}
              </Badge>
            </Group>
            <Text size="sm" c="dimmed">
              Agreements where this connector consumes an asset — start a transfer to pull the data.
            </Text>
            {renderTable(asConsumer, consumerColumns, 'This connector does not consume any assets yet. Negotiate one from the Catalog.')}
          </Stack>

          <Stack gap="xs">
            <Group gap="xs">
              <Title order={5}>As Provider</Title>
              <Badge variant="light" color="grape">
                {asProvider.length}
              </Badge>
            </Group>
            <Text size="sm" c="dimmed">
              Agreements where this connector provides an asset to a consumer.
            </Text>
            {renderTable(asProvider, providerColumns, 'No consumer has an agreement for this connector’s assets yet.')}
          </Stack>
        </>
      ) : (
        // Own DID unknown — cannot determine role, show a single combined list.
        renderTable(agreements, combinedColumns, 'Agreements appear here once contracts have been negotiated on this connector.')
      )}

      <Modal opened={detailOpened} onClose={closeDetail} title="Contract agreement details" size="lg">
        {detail && <DetailView fields={agreementDetailFields(detail)} raw={detail} />}
      </Modal>

      <Modal opened={transferOpened} onClose={closeTransfer} title="Transfer result" size="xl">
        {transferResult && <TransferResult result={transferResult} />}
      </Modal>
    </Stack>
  );
}
