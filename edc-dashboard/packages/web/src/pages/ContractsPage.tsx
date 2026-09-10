import { Button, Card, Group, Modal, MultiSelect, Select, Stack, Title } from '@mantine/core';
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

function contractDetailFields(c: EdcRecord): DetailField[] {
  const selector = c['assetsSelector'] ?? c['edc:assetsSelector'];
  const criteria = Array.isArray(selector) ? selector.length : selector ? 1 : 0;
  return [
    { label: '@id', value: <CopyId value={edcId(c)} />, full: true },
    { label: 'Access policy id', value: String(c['accessPolicyId'] ?? c['edc:accessPolicyId'] ?? '') },
    { label: 'Contract policy id', value: String(c['contractPolicyId'] ?? c['edc:contractPolicyId'] ?? '') },
    { label: 'Asset selector criteria', value: String(criteria) },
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
    { key: 'id', header: '@id', sortValue: (c) => edcId(c), render: (c) => <CopyId value={edcId(c)} /> },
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
        searchText={(c) => edcId(c)}
        searchPlaceholder="Search contract definitions…"
        emptyTitle="No contract definitions"
        onRowClick={(c) => { setDetail(c); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Contract definition details" size="lg">
        {detail && <DetailView fields={contractDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
