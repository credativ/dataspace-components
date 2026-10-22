// SPDX-License-Identifier: Apache-2.0

import { Badge, Button, Card, Group, Modal, Paper, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconPencil } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { identityHubApi } from '../../api';
import { CopyId } from '../../components/CopyId';
import { DataTable, type Column } from '../../components/DataTable';
import { DetailView, type DetailField } from '../../components/DetailView';
import { PageHeader } from '../../components/PageHeader';
import { ParticipantSelect } from '../../components/ParticipantSelect';
import { didServices, type DidService, type IhRecord } from '../../lib/identityhub';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

function didId(d: IhRecord): string {
  return String(d['id'] ?? '');
}
function vmCount(d: IhRecord): number {
  const vm = d['verificationMethod'];
  return Array.isArray(vm) ? vm.length : vm ? 1 : 0;
}

export function DidsPage() {
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [did, setDid] = useState('');
  const [patchBody, setPatchBody] = useState(
    JSON.stringify({ id: 'service-1', type: 'ProtocolEndpoint', serviceEndpoint: '${PARTICIPANT_DOMAIN}' }, null, 2),
  );
  const [detail, setDetail] = useState<IhRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const patchRef = useRef<HTMLDivElement>(null);

  const didsQ = useQuery({
    queryKey: ['identityhub', 'dids', participantId],
    queryFn: () => identityHubApi.queryDids(participantId!),
    enabled: !!participantId,
  });

  const patch = useMutation({
    mutationFn: () => identityHubApi.patchDidEndpoint(participantId!, did, JSON.parse(patchBody)),
    onSuccess: () => {
      notifySuccess('DID endpoint updated');
      void didsQ.refetch();
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const dids = (Array.isArray(didsQ.data) ? didsQ.data : []) as IhRecord[];

  /** Prefill the patch form from a service entry, close the modal and scroll to the form. */
  const editService = (docId: string, svc: DidService) => {
    setDid(docId);
    setPatchBody(JSON.stringify(svc, null, 2));
    close();
    setTimeout(() => patchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const serviceList = (d: IhRecord) => {
    const services = didServices(d);
    if (services.length === 0) return <Text size="sm" c="dimmed">No service endpoints</Text>;
    return (
      <Stack gap={6}>
        {services.map((svc) => (
          <Paper key={svc.id} withBorder p="xs">
            <Group justify="space-between" wrap="nowrap">
              <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                <Badge variant="light" color="blue" style={{ textTransform: 'none', flexShrink: 0 }}>{svc.type}</Badge>
                <Stack gap={0} style={{ minWidth: 0 }}>
                  <Text size="xs" c="dimmed" style={{ wordBreak: 'break-all' }}>{svc.id}</Text>
                  <Text size="sm" style={{ wordBreak: 'break-all' }}>{svc.serviceEndpoint}</Text>
                </Stack>
              </Group>
              <Button
                size="xs"
                variant="subtle"
                leftSection={<IconPencil size={14} />}
                style={{ flexShrink: 0 }}
                onClick={() => editService(didId(d), svc)}
              >
                Patch
              </Button>
            </Group>
          </Paper>
        ))}
      </Stack>
    );
  };

  const detailFields = (d: IhRecord): DetailField[] => [
    { label: 'DID', value: <CopyId value={didId(d)} />, full: true },
    { label: 'Service endpoints', value: serviceList(d), full: true },
    { label: 'Verification methods', value: String(vmCount(d)) },
  ];

  const columns: Column<IhRecord>[] = [
    { key: 'id', header: 'DID', sortValue: didId, render: (d) => <CopyId value={didId(d)} /> },
    { key: 'services', header: 'Service endpoints', sortValue: (d) => didServices(d).length, render: (d) => String(didServices(d).length) },
    { key: 'vm', header: 'Verification methods', sortValue: vmCount, render: (d) => String(vmCount(d)) },
  ];

  return (
    <Stack>
      <PageHeader title="DID Documents" description="Query and patch the participant's DID documents and service endpoints." />

      <Card withBorder>
        <ParticipantSelect value={participantId} onChange={setParticipantId} />
      </Card>

      {participantId && (
        <>
          <DataTable
            data={dids}
            columns={columns}
            loading={didsQ.isLoading}
            getRowKey={(d, i) => didId(d) || String(i)}
            searchText={(d) => didId(d)}
            searchPlaceholder="Search DID documents…"
            emptyTitle="No DID documents"
            emptyMessage="No DID documents found for this participant."
            onRowClick={(d) => { setDetail(d); open(); }}
            toolbar={
              <Button size="xs" variant="light" onClick={() => void didsQ.refetch()} loading={didsQ.isFetching}>
                Refresh
              </Button>
            }
          />

          <Card withBorder ref={patchRef}>
            <Title order={5} mb="xs">
              Patch service endpoint
            </Title>
            <TextInput label="DID" value={did} onChange={(e) => setDid(e.currentTarget.value)} mb="sm" />
            <Textarea autosize minRows={5} value={patchBody} onChange={(e) => setPatchBody(e.currentTarget.value)} styles={{ input: { fontFamily: 'monospace' } }} />
            <Group justify="flex-end" mt="sm">
              <Button onClick={() => patch.mutate()} loading={patch.isPending} disabled={!did}>
                Patch endpoint
              </Button>
            </Group>
          </Card>
        </>
      )}

      <Modal opened={opened} onClose={close} title="DID document details" size="lg">
        {detail && <DetailView fields={detailFields(detail)} raw={detail} />}
      </Modal>
    </Stack>
  );
}
