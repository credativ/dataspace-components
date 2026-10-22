// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Stack, TextInput, Textarea, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { CredentialRequestTemplateDto } from '@edc-dashboard/shared';
import { identityHubApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

const SAMPLE = JSON.stringify(
  {
    holderPid: 'credential-request-1',
    issuerDid: '${ISSUER_DID}',
    credentials: [{ format: 'VC1_0_JWT', type: 'MembershipCredential', id: 'membership-credential-def' }],
  },
  null,
  2,
);

interface TemplateBody {
  holderPid?: string;
  issuerDid?: string;
  credentials?: Array<{ format?: string; type?: string; id?: string }>;
}

function body(t: CredentialRequestTemplateDto): TemplateBody {
  return (t.content ?? {}) as TemplateBody;
}
function templateTypes(t: CredentialRequestTemplateDto): string[] {
  return (body(t).credentials ?? []).map((c) => String(c.type ?? '')).filter(Boolean);
}
function fmtDate(iso: string): string {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? iso : `${new Date(ts).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function templateDetailFields(t: CredentialRequestTemplateDto): DetailField[] {
  const b = body(t);
  return [
    { label: 'Filename', value: t.name, full: true },
    { label: 'Credential types', value: templateTypes(t).map((ty) => (
      <Badge key={ty} variant="light" color="blue" mr={4} style={{ textTransform: 'none' }}>{ty}</Badge>
    )), full: true },
    { label: 'Issuer DID', value: <CopyId value={String(b.issuerDid ?? '')} />, full: true },
    { label: 'Holder pid', value: String(b.holderPid ?? '') },
    { label: 'Created', value: fmtDate(t.createdAt) },
    { label: 'Updated', value: fmtDate(t.updatedAt) },
  ];
}

export function TemplatesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [content, setContent] = useState(SAMPLE);
  const [detail, setDetail] = useState<CredentialRequestTemplateDto | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const { data, isLoading } = useQuery({ queryKey: ['identityhub', 'templates'], queryFn: identityHubApi.templates });

  const save = useMutation({
    mutationFn: () => identityHubApi.saveTemplate(name, JSON.parse(content)),
    onSuccess: () => {
      notifySuccess('Template saved');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'templates'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (n: string) => identityHubApi.deleteTemplate(n),
    onSuccess: () => {
      notifySuccess('Template deleted');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'templates'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const templates = data ?? [];

  const columns: Column<CredentialRequestTemplateDto>[] = [
    { key: 'name', header: 'Filename', sortValue: (t) => t.name, render: (t) => t.name },
    {
      key: 'types',
      header: 'Credential types',
      sortValue: (t) => templateTypes(t).join(','),
      render: (t) => (
        <Group gap={4}>
          {templateTypes(t).map((ty) => (
            <Badge key={ty} variant="light" color="blue" style={{ textTransform: 'none' }}>{ty}</Badge>
          ))}
        </Group>
      ),
    },
    { key: 'issuer', header: 'Issuer DID', sortValue: (t) => String(body(t).issuerDid ?? ''), render: (t) => String(body(t).issuerDid ?? '') },
    {
      key: 'actions',
      header: '',
      width: 180,
      render: (t) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="light"
            leftSection={<IconEdit size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              setName(t.name);
              setContent(JSON.stringify(t.content, null, 2));
            }}
          >
            Edit
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'template', item: t.name, onConfirm: () => remove.mutate(t.name) });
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
      <PageHeader title="Credential Request Templates" description="Reusable credential-request bodies for the Identity Hub." />

      <Card>
        <Title order={5} mb="xs">
          Save template
        </Title>
        <TextInput label="Filename" placeholder="membership-credential.json" value={name} onChange={(e) => setName(e.currentTarget.value)} mb="sm" />
        <Textarea autosize minRows={8} value={content} onChange={(e) => setContent(e.currentTarget.value)} styles={{ input: { fontFamily: 'monospace' } }} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!name.endsWith('.json')}>
            Save
          </Button>
        </Group>
      </Card>

      <DataTable
        data={templates}
        columns={columns}
        loading={isLoading}
        getRowKey={(t) => t.id}
        searchText={(t) => `${t.name} ${templateTypes(t).join(' ')} ${String(body(t).issuerDid ?? '')}`}
        searchPlaceholder="Search templates…"
        emptyTitle="No templates"
        emptyMessage="Save a credential-request template above to reuse it on the Credentials page."
        onRowClick={(t) => { setDetail(t); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Request template details" size="lg">
        {detail && <DetailView fields={templateDetailFields(detail)} raw={detail.content} rawLabel="Template body (JSON)" />}
      </Modal>
    </Stack>
  );
}
