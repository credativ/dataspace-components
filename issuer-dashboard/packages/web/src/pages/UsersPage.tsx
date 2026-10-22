// SPDX-License-Identifier: Apache-2.0

import { Button, Group, Modal, PasswordInput, Stack, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { UserDto } from '@issuer-dashboard/shared';
import { usersApi } from '../api';
import { CopyId } from '../components/CopyId';
import { DataTable, type Column } from '../components/DataTable';
import { DetailView, type DetailField } from '../components/DetailView';
import { PageHeader } from '../components/PageHeader';
import { confirmDelete } from '../lib/confirm';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

function fmtDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : `${new Date(t).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function userDetailFields(u: UserDto): DetailField[] {
  return [
    { label: 'ID', value: <CopyId value={u.id} />, full: true },
    { label: 'Name', value: u.name },
    { label: 'Email', value: u.email },
    { label: 'Created', value: fmtDate(u.createdAt) },
    { label: 'Updated', value: fmtDate(u.updatedAt) },
  ];
}

export function UsersPage() {
  const qc = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const [editing, setEditing] = useState<UserDto | null>(null);
  const [detail, setDetail] = useState<UserDto | null>(null);
  const [detailOpened, { open: openDetail, close: closeDetail }] = useDisclosure(false);

  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: usersApi.list });

  const form = useForm({
    initialValues: { name: '', email: '', password: '' },
    validate: {
      name: (v) => (v ? null : 'Required'),
      email: (v) => (/^\S+@\S+$/.test(v) ? null : 'Invalid email'),
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.setValues({ name: '', email: '', password: '' });
    open();
  };
  const openEdit = (u: UserDto) => {
    setEditing(u);
    form.setValues({ name: u.name, email: u.email, password: '' });
    open();
  };

  const save = useMutation({
    mutationFn: async (values: { name: string; email: string; password: string }) =>
      editing
        ? usersApi.update(editing.id, { name: values.name, email: values.email, password: values.password || undefined })
        : usersApi.create(values),
    onSuccess: () => {
      notifySuccess(editing ? 'User updated' : 'User created');
      void qc.invalidateQueries({ queryKey: ['users'] });
      close();
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => usersApi.remove(id),
    onSuccess: () => {
      notifySuccess('User deleted');
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const users = data ?? [];

  const columns: Column<UserDto>[] = [
    { key: 'name', header: 'Name', sortValue: (u) => u.name, render: (u) => u.name },
    { key: 'email', header: 'Email', sortValue: (u) => u.email, render: (u) => u.email },
    {
      key: 'actions',
      header: '',
      width: 170,
      render: (u) => (
        <Group gap="xs" wrap="nowrap" justify="flex-end" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="light" leftSection={<IconEdit size={14} />} onClick={(e) => { e.stopPropagation(); openEdit(u); }}>
            Edit
          </Button>
          <Button
            size="xs"
            color="red"
            variant="light"
            leftSection={<IconTrash size={14} />}
            onClick={(e) => {
              e.stopPropagation();
              confirmDelete({ kind: 'user', item: u.email, onConfirm: () => remove.mutate(u.id) });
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
        title="Users"
        description="Dashboard user accounts."
        actions={
          <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>
            Create User
          </Button>
        }
      />

      <DataTable
        data={users}
        columns={columns}
        loading={isLoading}
        getRowKey={(u) => u.id}
        searchText={(u) => `${u.name} ${u.email}`}
        searchPlaceholder="Search users…"
        emptyTitle="No users"
        onRowClick={(u) => { setDetail(u); openDetail(); }}
      />

      <Modal opened={detailOpened} onClose={closeDetail} title="User details" size="lg">
        {detail && <DetailView fields={userDetailFields(detail)} raw={detail} />}
      </Modal>

      <Modal opened={opened} onClose={close} title={editing ? 'Edit user' : 'Create user'}>
        <form onSubmit={form.onSubmit((v) => save.mutate(v))}>
          <Stack>
            <TextInput label="Name" required {...form.getInputProps('name')} />
            <TextInput label="Email" required {...form.getInputProps('email')} />
            <PasswordInput label={editing ? 'Password (leave blank to keep)' : 'Password'} {...form.getInputProps('password')} />
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={save.isPending}>
                Save
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
