// SPDX-License-Identifier: Apache-2.0

import { Button, Card, Group, Modal, Select, SimpleGrid, Stack, TextInput, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { JsonEditor } from '../components/JsonEditor';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { RequestTraces } from '../components/RequestTraces';
import { confirmDelete } from '../lib/confirm';
import { edcId, toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

function count(v: unknown): number {
  return Array.isArray(v) ? v.length : v ? 1 : 0;
}

function policyDetailFields(p: EdcRecord): DetailField[] {
  const policy = (p['policy'] ?? {}) as EdcRecord;
  return [
    { label: '@id', value: <CopyId value={edcId(p)} />, full: true },
    { label: 'Policy type', value: String(policy['@type'] ?? p['@type'] ?? '') },
    { label: 'Permissions', value: String(count(policy['odrl:permission'])) },
    { label: 'Prohibitions', value: String(count(policy['odrl:prohibition'])) },
    { label: 'Obligations', value: String(count(policy['odrl:obligation'])) },
  ];
}

const SAMPLE = JSON.stringify(
  {
    '@context': { '@vocab': 'https://w3id.org/edc/v0.0.1/ns/', odrl: 'http://www.w3.org/ns/odrl/2/' },
    '@id': 'my-policy',
    policy: { '@type': 'Set', 'odrl:permission': [] },
  },
  null,
  2,
);

export function PoliciesPage() {
  const qc = useQueryClient();
  const [json, setJson] = useState(SAMPLE);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [placeholderValues, setPlaceholderValues] = useState<Record<string, string>>({});
  const [applying, setApplying] = useState(false);
  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const { data, isLoading, error } = useQuery({ queryKey: ['policies'], queryFn: edcApi.policies });
  const templatesQ = useQuery({ queryKey: ['policy-templates'], queryFn: edcApi.policyTemplates });

  const selectedTemplate = useMemo(
    () => templatesQ.data?.find((t) => t.name === templateName),
    [templatesQ.data, templateName],
  );

  const onSelectTemplate = (name: string | null) => {
    setTemplateName(name);
    const tpl = templatesQ.data?.find((t) => t.name === name);
    const seed: Record<string, string> = {};
    for (const p of tpl?.placeholders ?? []) seed[p] = p === 'POLICY_ID' ? (name ?? '').replace(/\.json$/, '') : '';
    setPlaceholderValues(seed);
  };

  const applyTemplate = async () => {
    if (!templateName) return;
    setApplying(true);
    try {
      const { content } = await edcApi.renderPolicyTemplate(templateName, placeholderValues);
      setJson(content);
      notifySuccess('Template applied');
    } catch (e) {
      notifyError(errorMessage(e), 'Failed to apply template');
    } finally {
      setApplying(false);
    }
  };

  const create = useMutation({
    mutationFn: (raw: string) => edcApi.createPolicy(raw),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess(res.message ?? 'Policy created');
        void qc.invalidateQueries({ queryKey: ['policies'] });
      } else notifyError(res.message ?? 'Failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => edcApi.deletePolicy(id),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess('Policy deleted');
        void qc.invalidateQueries({ queryKey: ['policies'] });
      } else notifyError(res.message ?? 'Failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const policies = toArray(data?.data);

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: '@id', sortValue: (p) => edcId(p), render: (p) => <CopyId value={edcId(p)} /> },
    {
      key: 'actions',
      header: '',
      width: 160,
      render: (p) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'policy', item: edcId(p), onConfirm: () => remove.mutate(edcId(p)) });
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
      <PageHeader title="Policies" description="ODRL policy definitions on the connector." />

      <Card>
        <Title order={5} mb="xs">
          Create policy definition
        </Title>
        <Group align="end" gap="sm" mb="sm">
          <Select
            style={{ minWidth: 260 }}
            label="Start from template"
            placeholder="Select a policy template"
            data={(templatesQ.data ?? []).map((t) => ({ value: t.name, label: t.name.replace(/\.json$/, '') }))}
            value={templateName}
            onChange={onSelectTemplate}
            clearable
            searchable
          />
          {selectedTemplate && (
            <Button variant="light" loading={applying} onClick={() => void applyTemplate()}>
              Apply template
            </Button>
          )}
        </Group>
        {selectedTemplate && selectedTemplate.placeholders.length > 0 && (
          <SimpleGrid cols={{ base: 1, sm: 2 }} mb="sm">
            {selectedTemplate.placeholders.map((p) => (
              <TextInput
                key={p}
                label={p}
                value={placeholderValues[p] ?? ''}
                onChange={(e) => setPlaceholderValues((v) => ({ ...v, [p]: e.currentTarget.value }))}
              />
            ))}
          </SimpleGrid>
        )}
        <JsonEditor value={json} onChange={setJson} />
        <Group justify="flex-end" mt="sm">
          <Button onClick={() => create.mutate(json)} loading={create.isPending}>
            Create
          </Button>
        </Group>
        {create.data?.requests && <RequestTraces traces={create.data.requests} />}
      </Card>

      <DataTable
        data={policies}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(p) => edcId(p)}
        searchText={(p) => edcId(p)}
        searchPlaceholder="Search policies…"
        emptyTitle="No policies"
        onRowClick={(p) => { setDetail(p); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Policy details" size="lg">
        {detail && <DetailView fields={policyDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
