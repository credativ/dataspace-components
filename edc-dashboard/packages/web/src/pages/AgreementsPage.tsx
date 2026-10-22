// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Group, Modal, Stack } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconArrowsExchange, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { AgreementDto, ApiResult } from '@edc-dashboard/shared';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { TransferResult } from '../components/TransferResult';
import { confirmDelete } from '../lib/confirm';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

function stateColor(state: string): string {
  if (/FINALIZED|COMPLETED|VERIFIED/i.test(state)) return 'green';
  if (/TERMINATED|ERROR|DECLINED/i.test(state)) return 'red';
  return 'gray';
}

function fmtDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : `${new Date(t).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function agreementDetailFields(a: AgreementDto): DetailField[] {
  return [
    { label: 'Agreement id', value: <CopyId value={a.contract_agreement_id} />, full: true },
    { label: 'Asset', value: a.asset_id },
    { label: 'State', value: <Badge color={stateColor(a.state)} variant="light">{a.state}</Badge> },
    { label: 'Transfer type', value: a.transfer_type },
    { label: 'Counter-party', value: <CopyId value={a.counter_party_address} />, full: true },
    { label: 'Connector', value: a.connector_id },
    { label: 'Created', value: fmtDate(a.createdAt) },
    { label: 'Updated', value: fmtDate(a.updatedAt) },
    ...(a.description ? [{ label: 'Description', value: a.description, full: true }] : []),
  ];
}

export function AgreementsPage() {
  const qc = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const [transferResult, setTransferResult] = useState<ApiResult | null>(null);
  const [detail, setDetail] = useState<AgreementDto | null>(null);
  const [detailOpened, { open: openDetail, close: closeDetail }] = useDisclosure(false);

  const { data, isLoading } = useQuery({ queryKey: ['agreements'], queryFn: edcApi.agreements });

  const remove = useMutation({
    mutationFn: (id: string) => edcApi.deleteAgreement(id),
    onSuccess: () => {
      notifySuccess('Agreement deleted');
      void qc.invalidateQueries({ queryKey: ['agreements'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const transfer = useMutation({
    mutationFn: (a: AgreementDto) =>
      edcApi.startTransfer({
        connector: a.connector_id,
        counter_party: a.counter_party_address,
        contract_id: a.contract_agreement_id,
        asset_id: a.asset_id,
      }),
    onSuccess: (res) => {
      setTransferResult(res);
      open();
      if (res.status === 200) notifySuccess(res.message ?? 'Transfer started');
      else notifyError(res.message ?? 'Transfer failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const agreements = data ?? [];

  const columns: Column<AgreementDto>[] = [
    { key: 'asset_id', header: 'Asset', sortValue: (a) => a.asset_id, render: (a) => a.asset_id },
    { key: 'contract_agreement_id', header: 'Agreement id', render: (a) => <CopyId value={a.contract_agreement_id} truncate /> },
    {
      key: 'state',
      header: 'State',
      sortValue: (a) => a.state,
      render: (a) => (
        <Badge color={stateColor(a.state)} variant="light">
          {a.state}
        </Badge>
      ),
    },
    { key: 'counter_party_address', header: 'Counter-party', render: (a) => <CopyId value={a.counter_party_address} truncate /> },
    {
      key: 'actions',
      header: '',
      width: 200,
      render: (a) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="light"
            leftSection={<IconArrowsExchange size={14} />}
            loading={transfer.isPending && transfer.variables === a}
            onClick={(e) => { e.stopPropagation(); transfer.mutate(a); }}
          >
            Transfer
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'agreement', item: a.contract_agreement_id, onConfirm: () => remove.mutate(a.id) });
            }}
          >
            Delete
          </Button>
        </Group>
      ),
    },
  ];

  return (
    <Stack>
      <PageHeader
        title="My Agreements"
        description="Contract agreements you negotiated, stored locally for quick access. For the connector's own live view, open Connector Agreements."
      />

      <DataTable
        data={agreements}
        columns={columns}
        loading={isLoading}
        getRowKey={(a) => a.id}
        searchText={(a) => `${a.asset_id} ${a.contract_agreement_id} ${a.counter_party_address}`}
        searchPlaceholder="Search agreements…"
        emptyTitle="No finalized agreements"
        emptyMessage="Negotiate a contract from the Catalog to see agreements here."
        onRowClick={(a) => { setDetail(a); openDetail(); }}
      />

      <Modal opened={detailOpened} onClose={closeDetail} title="Agreement details" size="lg">
        {detail && <DetailView fields={agreementDetailFields(detail)} raw={detail} />}
      </Modal>

      <Modal opened={opened} onClose={close} title="Transfer result" size="xl">
        {transferResult && <TransferResult result={transferResult} />}
      </Modal>
    </Stack>
  );
}
