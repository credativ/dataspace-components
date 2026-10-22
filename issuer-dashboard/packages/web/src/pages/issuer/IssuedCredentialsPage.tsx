// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { issuerApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { PageHeader } from '../../components/PageHeader';
import {
  credentialExpiry,
  credentialFormat,
  credentialHolder,
  credentialIssued,
  credentialStatusPurposes,
  credentialTypes,
  formatDate,
  isExpired,
  type IhRecord,
} from '../../lib/issuer';

function typesBadges(c: IhRecord) {
  const types = credentialTypes(c);
  if (types.length === 0) return <Text size="sm" c="dimmed">—</Text>;
  return (
    <Group gap={4}>
      {types.map((t) => (
        <Badge key={t} variant="light" color="blue" style={{ textTransform: 'none' }}>
          {t}
        </Badge>
      ))}
    </Group>
  );
}

function statusBadges(c: IhRecord) {
  const purposes = credentialStatusPurposes(c);
  if (purposes.length === 0) return <Badge variant="light" color="gray">No revocation</Badge>;
  return (
    <Group gap={4}>
      {purposes.map((p) => (
        <Badge key={p} variant="light" color="green" style={{ textTransform: 'none' }}>
          {p}
        </Badge>
      ))}
    </Group>
  );
}

function detailFields(c: IhRecord): DetailField[] {
  return [
    { label: 'Type', value: typesBadges(c), full: true },
    { label: 'Format', value: <Badge variant="light" color="gray" style={{ textTransform: 'none' }}>{credentialFormat(c)}</Badge> },
    { label: 'Status', value: statusBadges(c) },
    { label: 'Holder (subject)', value: <CopyId value={credentialHolder(c)} />, full: true },
    { label: 'Issued', value: formatDate(credentialIssued(c)) },
    { label: 'Expires', value: formatDate(credentialExpiry(c)) },
  ];
}

export function IssuedCredentialsPage() {
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['issued-credentials'],
    queryFn: issuerApi.issuedCredentials,
  });

  const credentials = (Array.isArray(data) ? data : []) as IhRecord[];

  const columns: Column<IhRecord>[] = [
    { key: 'type', header: 'Credential Type', sortValue: (c) => credentialTypes(c).join(','), render: typesBadges },
    { key: 'holder', header: 'Holder (Subject)', sortValue: credentialHolder, render: (c) => <CopyId value={credentialHolder(c)} truncate /> },
    { key: 'format', header: 'Format', sortValue: credentialFormat, render: (c) => <Badge variant="light" color="gray" style={{ textTransform: 'none' }}>{credentialFormat(c)}</Badge> },
    { key: 'issued', header: 'Issued', sortValue: (c) => credentialIssued(c) ?? '', render: (c) => <Text size="sm">{formatDate(credentialIssued(c))}</Text> },
    {
      key: 'expires',
      header: 'Expires',
      sortValue: (c) => credentialExpiry(c) ?? '',
      render: (c) => (
        <Text size="sm" c={isExpired(credentialExpiry(c)) ? 'red' : undefined}>
          {formatDate(credentialExpiry(c))}
        </Text>
      ),
    },
    { key: 'status', header: 'Status', render: statusBadges },
  ];

  return (
    <Stack>
      <PageHeader
        title="Issued Credentials"
        description="Verifiable credentials the issuer has issued (read-only)."
      />

      <Text size="sm" c="dimmed">
        Lifecycle operations (revoke / suspend / resume) are not available: the Issuer Service query API does not
        return the credential resource id they require.
      </Text>

      <DataTable
        data={credentials}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(_c, i) => String(i)}
        searchText={(c) => `${credentialTypes(c).join(' ')} ${credentialHolder(c)} ${credentialFormat(c)}`}
        searchPlaceholder="Search issued credentials…"
        emptyTitle="No issued credentials"
        emptyMessage="The issuer has not issued any verifiable credentials yet."
        onRowClick={(c) => { setDetail(c); open(); }}
        minWidth={760}
        toolbar={
          <Button size="xs" variant="light" onClick={() => void refetch()} loading={isFetching}>
            Refresh
          </Button>
        }
      />

      <Modal opened={opened} onClose={close} title="Credential details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
