// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Select, Stack, Text, Textarea, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { identityHubApi } from '../../api';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { PageHeader } from '../../components/PageHeader';
import { ParticipantSelect } from '../../components/ParticipantSelect';
import {
  credentialExpiry,
  credentialFormat,
  credentialIssued,
  credentialStatus,
  credentialStatusColor,
  credentialTypes,
  credentialValidity,
  formatDate,
  validityColor,
  type IhRecord,
} from '../../lib/identityhub';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

function credentialDetailFields(c: IhRecord): DetailField[] {
  const vc = (c['verifiableCredential'] ?? c) as IhRecord;
  const cred = (vc['credential'] ?? vc) as IhRecord;
  const issuerRaw = cred['issuer'];
  const issuer = typeof issuerRaw === 'object' && issuerRaw ? String((issuerRaw as IhRecord)['id'] ?? '') : String(issuerRaw ?? '');
  const subjRaw = cred['credentialSubject'];
  const subj = (Array.isArray(subjRaw) ? subjRaw[0] : subjRaw) as IhRecord | undefined;
  const validity = credentialValidity(c);
  return [
    { label: 'Type', value: credentialTypes(c).map((t) => (
      <Badge key={t} variant="light" color="blue" mr={4} style={{ textTransform: 'none' }}>{t}</Badge>
    )), full: true },
    { label: 'Format', value: credentialFormat(c) },
    { label: 'Status', value: <Badge variant="light" color={credentialStatusColor(c)} style={{ textTransform: 'none' }}>{credentialStatus(c)}</Badge> },
    { label: 'Issued', value: formatDate(credentialIssued(c)) },
    { label: 'Valid until', value: (
      <Group gap="xs" wrap="nowrap">
        <span>{formatDate(credentialExpiry(c))}</span>
        <Badge variant="light" color={validityColor(validity.level)} style={{ textTransform: 'none' }}>{validity.label}</Badge>
      </Group>
    ) },
    { label: 'Issuer', value: issuer, full: true },
    { label: 'Subject id', value: String(subj?.['id'] ?? ''), full: true },
  ];
}

export function CredentialsPage() {
  const qc = useQueryClient();
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [requestBody, setRequestBody] = useState('{}');
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const credentialsQ = useQuery({
    queryKey: ['identityhub', 'credentials', participantId],
    queryFn: () => identityHubApi.credentials(participantId!),
    enabled: !!participantId,
  });

  const templatesQ = useQuery({ queryKey: ['identityhub', 'templates'], queryFn: identityHubApi.templates });

  const applyTemplate = (name: string | null) => {
    const tpl = templatesQ.data?.find((t) => t.name === name);
    if (tpl) setRequestBody(JSON.stringify(tpl.content, null, 2));
  };

  const request = useMutation({
    mutationFn: () => identityHubApi.requestCredential(participantId!, JSON.parse(requestBody)),
    onSuccess: () => {
      notifySuccess('Credential request submitted');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'credentials', participantId] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const credentials = (Array.isArray(credentialsQ.data) ? credentialsQ.data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    {
      key: 'type',
      header: 'Type',
      sortValue: (c) => credentialTypes(c).join(','),
      render: (c) => {
        const types = credentialTypes(c);
        if (types.length === 0) return '—';
        return (
          <Group gap={4}>
            {types.map((t) => (
              <Badge key={t} variant="light" color="blue" style={{ textTransform: 'none' }}>
                {t}
              </Badge>
            ))}
          </Group>
        );
      },
    },
    {
      key: 'format',
      header: 'Format',
      sortValue: credentialFormat,
      render: (c) => (
        <Badge variant="light" color="gray" style={{ textTransform: 'none' }}>
          {credentialFormat(c)}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: credentialStatus,
      render: (c) => (
        <Badge variant="light" color={credentialStatusColor(c)} style={{ textTransform: 'none' }}>
          {credentialStatus(c)}
        </Badge>
      ),
    },
    { key: 'issued', header: 'Issued', sortValue: (c) => credentialIssued(c) ?? '', render: (c) => formatDate(credentialIssued(c)) },
    {
      key: 'validUntil',
      header: 'Valid until',
      sortValue: (c) => credentialExpiry(c) ?? '',
      render: (c) => {
        const v = credentialValidity(c);
        return (
          <Group gap="xs" wrap="nowrap">
            <Text size="sm">{formatDate(credentialExpiry(c))}</Text>
            <Badge variant="light" color={validityColor(v.level)} style={{ textTransform: 'none' }}>
              {v.label}
            </Badge>
          </Group>
        );
      },
    },
  ];

  return (
    <Stack>
      <PageHeader title="Credentials" description="Issued verifiable credentials and credential requests." />

      <Card withBorder>
        <ParticipantSelect value={participantId} onChange={setParticipantId} />
      </Card>

      {participantId && (
        <>
          <Card withBorder>
            <Title order={5} mb="xs">
              Request credential
            </Title>
            <Text size="sm" c="dimmed" mb="xs">
              Placeholders ${'{ISSUER_DID}'}, ${'{PARTICIPANT_DID}'}, ${'{PARTICIPANT_DID_BASE64}'},
              ${'{PARTICIPANT_DOMAIN}'} are substituted server-side.
            </Text>
            <Select
              label="Load from template"
              placeholder="Select a request template"
              data={(templatesQ.data ?? []).map((t) => ({ value: t.name, label: t.name }))}
              onChange={applyTemplate}
              mb="sm"
            />
            <Textarea autosize minRows={8} value={requestBody} onChange={(e) => setRequestBody(e.currentTarget.value)} styles={{ input: { fontFamily: 'monospace' } }} />
            <Group justify="flex-end" mt="sm">
              <Button onClick={() => request.mutate()} loading={request.isPending}>
                Submit request
              </Button>
            </Group>
          </Card>

          <DataTable
            data={credentials}
            columns={columns}
            loading={credentialsQ.isLoading}
            getRowKey={(_c, i) => String(i)}
            searchText={(c) => `${credentialTypes(c).join(' ')} ${credentialFormat(c)} ${credentialStatus(c)}`}
            searchPlaceholder="Search credentials…"
            emptyTitle="No credentials"
            emptyMessage="No verifiable credentials issued for this participant yet."
            onRowClick={(c) => { setDetail(c); open(); }}
            toolbar={
              <Button size="xs" variant="light" onClick={() => void credentialsQ.refetch()} loading={credentialsQ.isFetching}>
                Refresh
              </Button>
            }
          />
        </>
      )}

      <Modal opened={opened} onClose={close} title="Credential details" size="lg">
        {detail && <DetailView fields={credentialDetailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
