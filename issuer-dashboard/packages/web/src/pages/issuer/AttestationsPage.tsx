// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Code, Group, Modal, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { issuerApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { JsonEditor } from '../../components/JsonEditor';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { attestationTemplate, type IhRecord } from '../../lib/issuer';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

const SAMPLE = JSON.stringify(attestationTemplate(), null, 2);

function attId(a: IhRecord): string {
  return String(a['id'] ?? '');
}
function attType(a: IhRecord): string {
  return String(a['attestationType'] ?? '');
}

function detailFields(a: IhRecord): DetailField[] {
  return [
    { label: 'ID', value: <CopyId value={attId(a)} />, full: true },
    { label: 'Type', value: <Badge variant="light" color="blue" style={{ textTransform: 'none' }}>{attType(a)}</Badge> },
    { label: 'Configuration', value: <Code block>{JSON.stringify(a['configuration'] ?? {}, null, 2)}</Code>, full: true },
  ];
}

export function AttestationsPage() {
  const qc = useQueryClient();
  const [body, setBody] = useState(SAMPLE);
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['attestations'],
    queryFn: issuerApi.attestations,
  });

  const create = useMutation({
    mutationFn: (raw: string) => issuerApi.createAttestation(JSON.parse(raw)),
    onSuccess: () => {
      notifySuccess('Attestation definition created');
      void qc.invalidateQueries({ queryKey: ['attestations'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => issuerApi.deleteAttestation(id),
    onSuccess: () => {
      notifySuccess('Attestation definition deleted');
      void qc.invalidateQueries({ queryKey: ['attestations'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const attestations = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'id', header: 'ID', sortValue: attId, render: (a) => <CopyId value={attId(a)} truncate /> },
    { key: 'type', header: 'Type', sortValue: attType, render: (a) => <Badge variant="light" color="blue" style={{ textTransform: 'none' }}>{attType(a)}</Badge> },
    {
      key: 'config',
      header: 'Configuration',
      render: (a) => (
        <Text size="xs" c="dimmed" lineClamp={1} style={{ fontFamily: 'monospace' }}>
          {JSON.stringify(a['configuration'] ?? {})}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: 120,
      render: (a) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'attestation definition', item: attId(a), onConfirm: () => remove.mutate(attId(a)) });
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
      <PageHeader title="Attestation Definitions" description="Attestation sources the issuer draws credential claims from." />

      <Card>
        <Title order={5} mb="xs">
          Create attestation definition
        </Title>
        <JsonEditor value={body} onChange={setBody} minRows={8} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => create.mutate(body)} loading={create.isPending}>
            Create
          </Button>
        </Group>
      </Card>

      <DataTable
        data={attestations}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(a, i) => attId(a) || String(i)}
        searchText={(a) => `${attId(a)} ${attType(a)}`}
        searchPlaceholder="Search attestation definitions…"
        emptyTitle="No attestation definitions"
        emptyMessage="Create an attestation definition above to get started."
        onRowClick={(a) => { setDetail(a); open(); }}
        toolbar={
          <Button size="xs" variant="light" onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Attestation definition details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
