// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Stack, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { issuerApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { JsonEditor } from '../../components/JsonEditor';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { credentialDefinitionTemplate, type IhRecord } from '../../lib/issuer';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

const SAMPLE = JSON.stringify(credentialDefinitionTemplate(), null, 2);

function credId(c: IhRecord): string {
  return String(c['id'] ?? '');
}
function credType(c: IhRecord): string {
  return String(c['credentialType'] ?? '');
}
function credFormat(c: IhRecord): string {
  return String(c['format'] ?? '—');
}
function credValidity(c: IhRecord): string {
  return c['validity'] !== undefined && c['validity'] !== null ? String(c['validity']) : '—';
}

function detailFields(c: IhRecord): DetailField[] {
  return [
    { label: 'ID', value: <CopyId value={credId(c)} />, full: true },
    { label: 'Credential type', value: credType(c) },
    { label: 'Format', value: <Badge variant="light" color="gray" style={{ textTransform: 'none' }}>{credFormat(c)}</Badge> },
    { label: 'Validity (s)', value: credValidity(c) },
    { label: 'Attestations', value: (Array.isArray(c['attestations']) ? c['attestations'] : []).join(', ') || '—', full: true },
  ];
}

export function CredentialDefinitionsPage() {
  const qc = useQueryClient();
  const [body, setBody] = useState(SAMPLE);
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['credential-definitions'],
    queryFn: issuerApi.credentialDefinitions,
  });

  const save = useMutation({
    mutationFn: (raw: string) =>
      mode === 'edit' ? issuerApi.updateCredentialDefinition(JSON.parse(raw)) : issuerApi.createCredentialDefinition(JSON.parse(raw)),
    onSuccess: () => {
      notifySuccess(mode === 'edit' ? 'Credential definition updated' : 'Credential definition created');
      void qc.invalidateQueries({ queryKey: ['credential-definitions'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => issuerApi.deleteCredentialDefinition(id),
    onSuccess: () => {
      notifySuccess('Credential definition deleted');
      void qc.invalidateQueries({ queryKey: ['credential-definitions'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const startEdit = (c: IhRecord) => {
    setMode('edit');
    setBody(JSON.stringify(c, null, 2));
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const credentials = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'id', header: 'ID', sortValue: credId, render: (c) => <CopyId value={credId(c)} truncate /> },
    { key: 'type', header: 'Credential type', sortValue: credType, render: (c) => credType(c) },
    { key: 'format', header: 'Format', sortValue: credFormat, render: (c) => <Badge variant="light" color="gray" style={{ textTransform: 'none' }}>{credFormat(c)}</Badge> },
    { key: 'validity', header: 'Validity (s)', sortValue: (c) => Number(c['validity'] ?? 0), render: (c) => credValidity(c) },
    {
      key: 'actions',
      header: '',
      width: 170,
      render: (c) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="light" leftSection={<IconEdit size={14} />} onClick={(e) => { e.stopPropagation(); startEdit(c); }}>
            Edit
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'credential definition', item: credId(c), onConfirm: () => remove.mutate(credId(c)) });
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
      <PageHeader title="Credential Definitions" description="Credential types the issuer can issue." />

      <Card ref={editorRef}>
        <Group justify="space-between" mb="xs">
          <Title order={5}>{mode === 'edit' ? 'Edit credential definition' : 'Create credential definition'}</Title>
          {mode === 'edit' && (
            <Button size="xs" variant="subtle" onClick={() => { setMode('create'); setBody(SAMPLE); }}>
              New instead
            </Button>
          )}
        </Group>
        <JsonEditor value={body} onChange={setBody} minRows={8} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => save.mutate(body)} loading={save.isPending}>
            {mode === 'edit' ? 'Update' : 'Create'}
          </Button>
        </Group>
      </Card>

      <DataTable
        data={credentials}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(c, i) => credId(c) || String(i)}
        searchText={(c) => `${credId(c)} ${credType(c)} ${credFormat(c)}`}
        searchPlaceholder="Search credential definitions…"
        emptyTitle="No credential definitions"
        emptyMessage="Create a credential definition above to get started."
        onRowClick={(c) => { setDetail(c); open(); }}
        toolbar={
          <Button size="xs" variant="light" onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Credential definition details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
