// SPDX-License-Identifier: Apache-2.0

import { Button, Card, Group, Modal, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { DEFINITION_RESOURCE_TYPES, type DefinitionResourceType, type DefinitionTemplateDto } from '@issuer-dashboard/shared';
import { definitionsApi } from '../../api';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { JsonEditor } from '../../components/JsonEditor';
import { PageHeader } from '../../components/PageHeader';
import { confirmDelete } from '../../lib/confirm';
import { definitionTemplateFor } from '../../lib/issuer';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

const LABELS: Record<DefinitionResourceType, string> = {
  attestations: 'Attestations',
  credentials: 'Credentials',
  participants: 'Participants',
};

/** Extract the most identifying field of a stored definition, for the table. */
function keyField(content: unknown): string {
  const c = (content ?? {}) as Record<string, unknown>;
  return String(c['id'] ?? c['holderId'] ?? c['did'] ?? '—');
}

function detailFields(t: DefinitionTemplateDto): DetailField[] {
  return [
    { label: 'Filename', value: t.name, full: true },
    { label: 'Resource type', value: LABELS[t.resourceType] },
    { label: 'Key field', value: keyField(t.content) },
  ];
}

export function DefinitionsPage() {
  const qc = useQueryClient();
  const [resourceType, setResourceType] = useState<DefinitionResourceType>('attestations');
  const [name, setName] = useState('new-definition.json');
  const [content, setContent] = useState(() => JSON.stringify(definitionTemplateFor('attestations'), null, 2));
  const [detail, setDetail] = useState<DefinitionTemplateDto | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['definitions', resourceType],
    queryFn: () => definitionsApi.list(resourceType),
  });

  const switchType = (rt: DefinitionResourceType) => {
    setResourceType(rt);
    setName('new-definition.json');
    setContent(JSON.stringify(definitionTemplateFor(rt), null, 2));
  };

  const save = useMutation({
    mutationFn: () => definitionsApi.save(resourceType, name, JSON.parse(content)),
    onSuccess: () => {
      notifySuccess(`Definition ${name} saved`);
      void qc.invalidateQueries({ queryKey: ['definitions', resourceType] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (n: string) => definitionsApi.remove(resourceType, n),
    onSuccess: () => {
      notifySuccess('Definition deleted');
      void qc.invalidateQueries({ queryKey: ['definitions', resourceType] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const startEdit = (t: DefinitionTemplateDto) => {
    setName(t.name);
    setContent(JSON.stringify(t.content, null, 2));
    setTimeout(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const templates = data ?? [];

  const columns: Column<DefinitionTemplateDto>[] = [
    { key: 'name', header: 'Filename', sortValue: (t) => t.name, render: (t) => t.name },
    { key: 'key', header: 'ID / Key field', sortValue: (t) => keyField(t.content), render: (t) => <Text size="sm" ff="monospace">{keyField(t.content)}</Text> },
    {
      key: 'preview',
      header: 'Preview',
      render: (t) => (
        <Text size="xs" c="dimmed" lineClamp={1} style={{ fontFamily: 'monospace', maxWidth: 300 }}>
          {JSON.stringify(t.content)}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: 170,
      render: (t) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="light" leftSection={<IconEdit size={14} />} onClick={(e) => { e.stopPropagation(); startEdit(t); }}>
            Edit
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'definition', item: t.name, onConfirm: () => remove.mutate(t.name) });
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
        title="Definition Templates"
        description="Reusable JSON definitions for attestations, credentials and participants (stored in the dashboard database)."
      />

      <SegmentedControl
        value={resourceType}
        onChange={(v) => switchType(v as DefinitionResourceType)}
        data={DEFINITION_RESOURCE_TYPES.map((rt) => ({ value: rt, label: LABELS[rt] }))}
      />

      <Card ref={editorRef}>
        <Title order={5} mb="xs">
          Save {LABELS[resourceType].toLowerCase()} definition
        </Title>
        <TextInput label="Filename" placeholder="my-definition.json" value={name} onChange={(e) => setName(e.currentTarget.value)} mb="sm" />
        <JsonEditor value={content} onChange={setContent} minRows={8} />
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
        searchText={(t) => `${t.name} ${keyField(t.content)}`}
        searchPlaceholder="Search definitions…"
        emptyTitle="No definitions"
        emptyMessage={`Save a ${LABELS[resourceType].toLowerCase()} definition above to reuse it.`}
        onRowClick={(t) => { setDetail(t); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Definition details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail.content} rawLabel="Definition body (JSON)" />}
      </Modal>
    </Stack>
  );
}
