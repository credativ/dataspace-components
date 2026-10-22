// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { configApi, issuerApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { JsonEditor } from '../../components/JsonEditor';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { issuerActive, issuerDeleteId, issuerId, issuerRoles, issuerTemplate, type IhRecord } from '../../lib/issuer';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

function detailFields(p: IhRecord): DetailField[] {
  const roles = issuerRoles(p);
  const key = (p['key'] ?? {}) as IhRecord;
  const keyGen = (key['keyGeneratorParams'] ?? {}) as IhRecord;
  return [
    { label: 'DID', value: <CopyId value={issuerId(p)} />, full: true },
    {
      label: 'Roles',
      value: roles.length
        ? roles.map((r) => (
            <Badge key={r} variant="light" color="blue" mr={4} style={{ textTransform: 'none' }}>
              {r}
            </Badge>
          ))
        : '—',
      full: true,
    },
    { label: 'Active', value: <Badge variant="light" color={issuerActive(p) ? 'green' : 'gray'}>{issuerActive(p) ? 'active' : 'inactive'}</Badge> },
    { label: 'Key id', value: String(key['keyId'] ?? ''), full: true },
    { label: 'Private key alias', value: String(key['privateKeyAlias'] ?? '') },
    { label: 'Algorithm', value: String(keyGen['algorithm'] ?? '') },
  ];
}

export function IssuersPage() {
  const qc = useQueryClient();
  const { data: config } = useQuery({ queryKey: ['config'], queryFn: configApi.get });
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [body, setBody] = useState('');
  const [initialised, setInitialised] = useState(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['issuers'],
    queryFn: issuerApi.issuers,
  });

  // Seed the editor from a template once the issuer domain is known.
  if (!initialised && config) {
    setBody(JSON.stringify(issuerTemplate(config.issuerDomain), null, 2));
    setInitialised(true);
  }

  const create = useMutation({
    mutationFn: (raw: string) => issuerApi.createIssuer(JSON.parse(raw)),
    onSuccess: () => {
      notifySuccess('Issuer created');
      void qc.invalidateQueries({ queryKey: ['issuers'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => issuerApi.deleteIssuer(id),
    onSuccess: () => {
      notifySuccess('Issuer deleted');
      void qc.invalidateQueries({ queryKey: ['issuers'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const issuers = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'did', header: 'DID', sortValue: issuerId, render: (p) => <CopyId value={issuerId(p)} truncate /> },
    {
      key: 'roles',
      header: 'Roles',
      render: (p) => {
        const roles = issuerRoles(p);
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
      sortValue: (p) => (issuerActive(p) ? 1 : 0),
      render: (p) => (
        <Badge variant="light" color={issuerActive(p) ? 'green' : 'gray'}>
          {issuerActive(p) ? 'active' : 'inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: 140,
      render: (p) => {
        const id = issuerDeleteId(p);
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
                  confirmDelete({ kind: 'issuer', item: id, onConfirm: () => remove.mutate(id) });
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
      <PageHeader title="Issuers" description="Participant contexts registered in the Issuer Service." />

      <Card>
        <Title order={5} mb="xs">
          Create issuer participant context
        </Title>
        <JsonEditor value={body} onChange={setBody} minRows={8} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => create.mutate(body)} loading={create.isPending} disabled={!body}>
            Create
          </Button>
        </Group>
      </Card>

      <DataTable
        data={issuers}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(p, i) => issuerId(p) || String(i)}
        searchText={(p) => `${issuerId(p)} ${issuerRoles(p).join(' ')}`}
        searchPlaceholder="Search issuers…"
        emptyTitle="No issuers"
        emptyMessage="Create an issuer participant context above to get started."
        onRowClick={(p) => { setDetail(p); open(); }}
        toolbar={
          <Button size="xs" variant="light" onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Issuer details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
