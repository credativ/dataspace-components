// SPDX-License-Identifier: Apache-2.0

import { Button, Card, Group, Modal, Stack, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { issuerApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { JsonEditor } from '../../components/JsonEditor';
import { PageHeader } from '../../components/PageHeader';
import { holderDid, holderId, holderName, holderTemplate, type IhRecord } from '../../lib/issuer';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

const SAMPLE = JSON.stringify(holderTemplate(), null, 2);

function detailFields(h: IhRecord): DetailField[] {
  return [
    { label: 'Holder ID', value: <CopyId value={holderId(h)} />, full: true },
    { label: 'Name', value: holderName(h) || '—' },
    { label: 'DID', value: <CopyId value={holderDid(h)} />, full: true },
  ];
}

export function HoldersPage() {
  const qc = useQueryClient();
  const [body, setBody] = useState(SAMPLE);
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['holders'],
    queryFn: issuerApi.holders,
  });

  const save = useMutation({
    mutationFn: (raw: string) =>
      mode === 'edit' ? issuerApi.updateHolder(JSON.parse(raw)) : issuerApi.createHolder(JSON.parse(raw)),
    onSuccess: () => {
      notifySuccess(mode === 'edit' ? 'Holder updated' : 'Holder created');
      void qc.invalidateQueries({ queryKey: ['holders'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const startEdit = (h: IhRecord) => {
    setMode('edit');
    setBody(JSON.stringify(h, null, 2));
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const holders = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'holderId', header: 'Holder ID', sortValue: holderId, render: (h) => <CopyId value={holderId(h)} truncate /> },
    { key: 'name', header: 'Name', sortValue: holderName, render: (h) => holderName(h) || '—' },
    { key: 'did', header: 'DID', sortValue: holderDid, render: (h) => <CopyId value={holderDid(h)} truncate /> },
    {
      key: 'actions',
      header: '',
      width: 190,
      render: (h) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="light" leftSection={<IconEdit size={14} />} onClick={(e) => { e.stopPropagation(); startEdit(h); }}>
            Edit
          </Button>
          <Tooltip label="Not supported by the Issuer Service API (HTTP 405)" withArrow>
            <Button size="xs" color="red" variant="light" disabled>
              Delete
            </Button>
          </Tooltip>
        </Group>
      ),
    },
  ];

  return (
    <Stack>
      <PageHeader title="Holders" description="Participants the issuer issues credentials to." />

      <Card ref={editorRef}>
        <Group justify="space-between" mb="xs">
          <Title order={5}>{mode === 'edit' ? 'Edit holder' : 'Create holder'}</Title>
          {mode === 'edit' && (
            <Button size="xs" variant="subtle" onClick={() => { setMode('create'); setBody(SAMPLE); }}>
              New instead
            </Button>
          )}
        </Group>
        <JsonEditor value={body} onChange={setBody} minRows={6} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => save.mutate(body)} loading={save.isPending}>
            {mode === 'edit' ? 'Update' : 'Create'}
          </Button>
        </Group>
      </Card>

      <DataTable
        data={holders}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(h, i) => holderId(h) || String(i)}
        searchText={(h) => `${holderId(h)} ${holderName(h)} ${holderDid(h)}`}
        searchPlaceholder="Search holders…"
        emptyTitle="No holders"
        emptyMessage="Create a holder above to get started."
        onRowClick={(h) => { setDetail(h); open(); }}
        toolbar={
          <Button size="xs" variant="light" onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Holder details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
