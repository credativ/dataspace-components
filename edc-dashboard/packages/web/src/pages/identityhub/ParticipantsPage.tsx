// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Stack, Text, Textarea, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { identityHubApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { extractParticipantId, participantActive, participantRoles, type IhRecord } from '../../lib/identityhub';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

function participantDetailFields(p: IhRecord): DetailField[] {
  const roles = participantRoles(p);
  const active = participantActive(p);
  const key = (p['key'] ?? {}) as IhRecord;
  const keyGen = (key['keyGeneratorParams'] ?? {}) as IhRecord;
  return [
    { label: 'DID', value: <CopyId value={extractParticipantId(p)} />, full: true },
    { label: 'Roles', value: roles.length ? roles.map((r) => (
      <Badge key={r} variant="light" color="blue" mr={4} style={{ textTransform: 'none' }}>{r}</Badge>
    )) : '—', full: true },
    { label: 'Active', value: <Badge variant="light" color={active ? 'green' : 'gray'}>{active ? 'active' : 'inactive'}</Badge> },
    { label: 'Key id', value: String(key['keyId'] ?? ''), full: true },
    { label: 'Private key alias', value: String(key['privateKeyAlias'] ?? '') },
    { label: 'Algorithm', value: String(keyGen['algorithm'] ?? '') },
  ];
}

const SAMPLE = JSON.stringify(
  {
    roles: [],
    active: true,
    participantId: 'did:web:example',
    did: 'did:web:example',
    key: { keyId: 'did:web:example#key-1', privateKeyAlias: 'example-alias', keyGeneratorParams: { algorithm: 'EC' } },
  },
  null,
  2,
);

export function ParticipantsPage() {
  const qc = useQueryClient();
  const [body, setBody] = useState(SAMPLE);
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const { data, isLoading } = useQuery({
    queryKey: ['identityhub', 'participants'],
    queryFn: identityHubApi.participants,
  });

  const create = useMutation({
    mutationFn: (raw: string) => identityHubApi.createParticipant(JSON.parse(raw)),
    onSuccess: () => {
      notifySuccess('Participant created');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'participants'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => identityHubApi.deleteParticipant(id),
    onSuccess: () => {
      notifySuccess('Participant deleted');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'participants'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const participants = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'did', header: 'DID', sortValue: extractParticipantId, render: (p) => <CopyId value={extractParticipantId(p)} /> },
    {
      key: 'roles',
      header: 'Roles',
      render: (p) => {
        const roles = participantRoles(p);
        if (roles.length === 0) return <Text c="dimmed" size="sm">—</Text>;
        return (
          <Group gap={4}>
            {roles.map((r) => (
              <Badge key={r} variant="light" color="blue" style={{ textTransform: 'none' }}>
                {r}
              </Badge>
            ))}
          </Group>
        );
      },
    },
    {
      key: 'active',
      header: 'Active',
      sortValue: (p) => (participantActive(p) ? 1 : 0),
      render: (p) => {
        const active = participantActive(p);
        return (
          <Badge variant="light" color={active ? 'green' : 'gray'}>
            {active ? 'active' : 'inactive'}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      width: 180,
      render: (p) => {
        const id = extractParticipantId(p);
        return (
          <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
            {id && (
              <Button
                size="xs"
                color="red"
                variant="light"
                leftSection={<IconTrash size={14} />}
                onClick={(e) => {
                  e.stopPropagation();
                  confirmDelete({ kind: 'participant', item: id, onConfirm: () => remove.mutate(id) });
                }}
              >
                Delete
              </Button>
            )}
          </Group>
        );
      },
    },
  ];

  return (
    <Stack>
      <PageHeader title="Participants" description="Participant contexts registered in the Identity Hub." />

      <Card>
        <Title order={5} mb="xs">
          Create participant context
        </Title>
        <Textarea autosize minRows={8} value={body} onChange={(e) => setBody(e.currentTarget.value)} styles={{ input: { fontFamily: 'monospace' } }} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => create.mutate(body)} loading={create.isPending}>
            Create
          </Button>
        </Group>
      </Card>

      <DataTable
        data={participants}
        columns={columns}
        loading={isLoading}
        getRowKey={(p, i) => extractParticipantId(p) || String(i)}
        searchText={(p) => `${extractParticipantId(p)} ${participantRoles(p).join(' ')}`}
        searchPlaceholder="Search participants…"
        emptyTitle="No participants"
        emptyMessage="Create a participant context above to get started."
        onRowClick={(p) => { setDetail(p); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Participant details" size="lg">
        {detail && <DetailView fields={participantDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
