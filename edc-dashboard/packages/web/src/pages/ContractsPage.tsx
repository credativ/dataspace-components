// SPDX-License-Identifier: Apache-2.0

import { Button, Card, Group, Modal, MultiSelect, Select, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { RequestTraces } from '../components/RequestTraces';
import { confirmDelete } from '../lib/confirm';
import { edcId, edcName, toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

function policyOf(contract: EdcRecord, kind: 'access' | 'contract'): string {
  return String(contract[`${kind}PolicyId`] ?? contract[`edc:${kind}PolicyId`] ?? '');
}

/** Explicit IDs are only a complete asset list for a single ID criterion.
 * Other selectors may include property filters and must not be presented as a fixed list. */
function contractAssets(contract: EdcRecord): { ids: string[]; criteria: number; explicit: boolean } {
  const selector = contract['assetsSelector'] ?? contract['edc:assetsSelector'];
  const criteria = toArray(selector);
  if (criteria.length === 1) {
    const criterion = criteria[0]!;
    const left = criterion['operandLeft'] ?? criterion['edc:operandLeft'];
    const operator = criterion['operator'] ?? criterion['edc:operator'];
    const right = criterion['operandRight'] ?? criterion['edc:operandRight'];
    if (['id', '@id', 'edc:id', 'https://w3id.org/edc/v0.0.1/ns/id'].includes(String(left))) {
      const values = operator === '=' && typeof right === 'string' ? [right] : operator === 'in' && Array.isArray(right) ? right : null;
      if (values && values.every((value) => typeof value === 'string')) {
        return { ids: [...new Set(values as string[])], criteria: 1, explicit: true };
      }
    }
  }
  return { ids: [], criteria: criteria.length, explicit: false };
}

function contractDetailFields(c: EdcRecord, assetNames: Map<string, string>): DetailField[] {
  const selection = contractAssets(c);
  return [
    { label: '@id', value: <CopyId value={edcId(c)} />, full: true },
    { label: 'Access policy', value: <CopyId value={policyOf(c, 'access')} /> },
    { label: 'Contract policy', value: <CopyId value={policyOf(c, 'contract')} /> },
    {
      label: 'Assets',
      full: true,
      value: selection.explicit ? (
        selection.ids.length ? <Stack gap="sm">{selection.ids.map((id) => (
          <div key={id}>
            {assetNames.get(id) && assetNames.get(id) !== id && <Text size="sm">{assetNames.get(id)}</Text>}
            <CopyId value={id} />
          </div>
        ))}</Stack> : 'No assets selected'
      ) : selection.criteria === 0 ? 'No explicit asset list — see Full record (JSON).' : 'Dynamic asset selection — see the selector in Full record (JSON).',
    },
    { label: 'Asset selector criteria', value: String(selection.criteria) },
  ];
}

export function ContractsPage() {
  const qc = useQueryClient();
  const [policyId, setPolicyId] = useState<string | null>(null);
  const [contractId, setContractId] = useState<string | null>(null);
  const [assets, setAssets] = useState<string[]>([]);
  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const contractsQ = useQuery({ queryKey: ['contracts'], queryFn: edcApi.contracts });
  const policiesQ = useQuery({ queryKey: ['policies'], queryFn: edcApi.policies });
  const assetsQ = useQuery({ queryKey: ['assets'], queryFn: edcApi.assets });

  const policyOptions = toArray(policiesQ.data?.data).map((p) => ({ value: edcId(p), label: edcId(p) }));
  const assetOptions = toArray(assetsQ.data).map((a) => ({ value: edcId(a), label: `${edcName(a)} (${edcId(a)})` }));
  const contracts = toArray(contractsQ.data?.data);
  const assetNames = new Map(toArray(assetsQ.data).map((asset) => [edcId(asset), edcName(asset)]));
  const showDetail = (contract: EdcRecord) => { setDetail(contract); open(); };

  const create = useMutation({
    mutationFn: () => edcApi.createContract({ policyId: policyId!, contractId: contractId!, asset: assets }),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess(res.message ?? 'Contract created');
        void qc.invalidateQueries({ queryKey: ['contracts'] });
      } else notifyError(res.message ?? 'Failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => edcApi.deleteContract(id),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess('Contract deleted');
        void qc.invalidateQueries({ queryKey: ['contracts'] });
      } else notifyError(res.message ?? 'Failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const canCreate = policyId && contractId && assets.length > 0;

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: '@id', minWidth: 210, sortValue: edcId, render: (c) => <CopyId value={edcId(c)} truncate /> },
    { key: 'accessPolicy', header: 'Access policy', minWidth: 210, sortValue: (c) => policyOf(c, 'access'), render: (c) => <CopyId value={policyOf(c, 'access')} truncate /> },
    { key: 'contractPolicy', header: 'Contract policy', minWidth: 210, sortValue: (c) => policyOf(c, 'contract'), render: (c) => <CopyId value={policyOf(c, 'contract')} truncate /> },
    {
      key: 'assets',
      header: 'Assets',
      minWidth: 240,
      render: (c) => {
        const selection = contractAssets(c);
        if (!selection.explicit) return <Text size="sm">{selection.criteria ? `Dynamic selection (${selection.criteria} criteria)` : 'No explicit asset list'}</Text>;
        if (!selection.ids.length) return <Text size="sm" c="dimmed">No assets selected</Text>;
        return (
          <Stack gap={4}>
            {selection.ids.slice(0, 2).map((id) => (
              <Tooltip key={id} label={`${assetNames.get(id) ?? id}${assetNames.get(id) && assetNames.get(id) !== id ? ` (${id})` : ''}`} multiline maw={480} events={{ hover: true, focus: true, touch: true }}>
                <Text size="sm" truncate maw={280} tabIndex={0}>{assetNames.get(id) ?? id}</Text>
              </Tooltip>
            ))}
            {selection.ids.length > 2 && (
              <Button size="compact-xs" variant="subtle" style={{ alignSelf: 'flex-start' }} onClick={(event) => { event.stopPropagation(); showDetail(c); }} aria-label={`Show all ${selection.ids.length} assets`}>
                + {selection.ids.length - 2} more
              </Button>
            )}
          </Stack>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      width: 160,
      render: (c) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'contract definition', item: edcId(c), onConfirm: () => remove.mutate(edcId(c)) });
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
      <PageHeader title="Contract Definitions" description="Bind assets to access and contract policies." />

      <Card>
        <Title order={5} mb="xs">
          Create contract definition
        </Title>
        <Group grow align="start">
          <Select label="Access policy" data={policyOptions} value={policyId} onChange={setPolicyId} searchable />
          <Select label="Contract policy" data={policyOptions} value={contractId} onChange={setContractId} searchable />
        </Group>
        <MultiSelect mt="sm" label="Assets" data={assetOptions} value={assets} onChange={setAssets} searchable />
        <Group justify="flex-end" mt="sm">
          <Button disabled={!canCreate} loading={create.isPending} onClick={() => create.mutate()}>
            Create
          </Button>
        </Group>
        {create.data?.requests && <RequestTraces traces={create.data.requests} />}
      </Card>

      <DataTable
        data={contracts}
        columns={columns}
        loading={contractsQ.isLoading}
        error={contractsQ.error}
        getRowKey={(c) => edcId(c)}
        searchText={(c) => [edcId(c), policyOf(c, 'access'), policyOf(c, 'contract'), ...contractAssets(c).ids.flatMap((id) => [id, assetNames.get(id) ?? ''])].join(' ')}
        searchPlaceholder="Search contract definitions…"
        emptyTitle="No contract definitions"
        onRowClick={showDetail}
      />

      <Modal opened={opened} onClose={close} title="Contract definition details" size="lg">
        {detail && <DetailView fields={contractDetailFields(detail, assetNames)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
