// SPDX-License-Identifier: Apache-2.0

import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { edcApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { JsonEditor } from '../components/JsonEditor';
import { PageHeader } from '../components/PageHeader';
import { DetailView } from '../components/DetailView';
import { confirmDelete } from '../lib/confirm';
import { assetDetailFields } from '../lib/detailFields';
import { assetType, edcId, edcProps, toArray, type EdcRecord } from '../lib/edc';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

export function AssetsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [detail, setDetail] = useState<EdcRecord | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [editText, setEditText] = useState('');
  const [editOpened, { open: openEdit, close: closeEdit }] = useDisclosure(false);
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['assets'], queryFn: edcApi.assets });

  const assets = toArray(data);

  const remove = useMutation({
    mutationFn: (id: string) => edcApi.deleteAsset(id),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess('Asset deleted');
        void qc.invalidateQueries({ queryKey: ['assets'] });
      } else {
        // Surfaces the connector's reason (e.g. 409: referenced by a contract agreement).
        notifyError(res.message ?? 'Failed to delete asset', 'Cannot delete asset');
      }
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const save = useMutation({
    mutationFn: () => edcApi.createAssetRaw(JSON.parse(editText)),
    onSuccess: (res) => {
      if (res.status === 200) {
        notifySuccess('Asset saved');
        closeEdit();
        void qc.invalidateQueries({ queryKey: ['assets'] });
      } else {
        notifyError(res.message ?? 'Failed to save asset', 'Cannot save asset');
      }
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const startEdit = (a: EdcRecord) => {
    setEditText(JSON.stringify(a, null, 2));
    openEdit();
  };

  const columns: Column<EdcRecord>[] = [
    { key: 'id', header: '@id', sortValue: (a) => edcId(a), render: (a) => <CopyId value={edcId(a)} truncate /> },
    { key: 'name', header: 'Name', sortValue: (a) => String(edcProps(a)['name'] ?? ''), render: (a) => String(edcProps(a)['name'] ?? '') },
    { key: 'type', header: 'Type', sortValue: assetType, render: assetType },
    {
      key: 'actions',
      header: '',
      width: 170,
      render: (a) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="light" leftSection={<IconEdit size={14} />} onClick={(e) => { e.stopPropagation(); startEdit(a); }}>
            Edit
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'asset', item: edcId(a), onConfirm: () => remove.mutate(edcId(a)) });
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
        title="Assets"
        description="Data assets registered on the connector."
        actions={
          <>
            <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={() => void refetch()} loading={isFetching}>
              Refresh
            </Button>
            <Button leftSection={<IconPlus size={16} />} onClick={() => navigate('/assets/create')}>
              Create Asset
            </Button>
          </>
        }
      />

      <DataTable
        data={assets}
        columns={columns}
        loading={isLoading}
        error={error}
        getRowKey={(a) => edcId(a)}
        searchText={(a) => `${edcId(a)} ${String(edcProps(a)['name'] ?? '')}`}
        searchPlaceholder="Search assets…"
        emptyTitle="No assets"
        emptyMessage="Create an asset to expose data on the connector."
        emptyAction={
          <Button mt="xs" leftSection={<IconPlus size={16} />} onClick={() => navigate('/assets/create')}>
            Create Asset
          </Button>
        }
        onRowClick={(a) => { setDetail(a); open(); }}
      />

      <Modal opened={opened} onClose={close} title="Asset details" size="lg">
        {detail && <DetailView fields={assetDetailFields(detail)} raw={detail} />}
      </Modal>

      <Modal opened={editOpened} onClose={closeEdit} title="Edit asset" size="lg">
        <Stack>
          <Text size="sm" c="dimmed">
            Edits the raw JSON-LD asset document and re-submits it (upsert by <code>@id</code>). The connector may
            reject changes to a referenced asset.
          </Text>
          <JsonEditor minRows={12} value={editText} onChange={setEditText} />
          <Group justify="flex-end">
            <Button variant="default" onClick={closeEdit}>
              Cancel
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
