// SPDX-License-Identifier: Apache-2.0

import { Alert, Anchor, Button, Card, Group, Stack, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useMutation } from '@tanstack/react-query';
import { IconInfoCircle } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import { edcApi } from '../api';
import { PageHeader } from '../components/PageHeader';
import { TransferResult } from '../components/TransferResult';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

export function TransferPage() {
  const form = useForm({
    initialValues: { connector: '', counter_party: '', contract_id: '', asset_id: '' },
  });

  const transfer = useMutation({
    mutationFn: () => edcApi.startTransfer(form.values),
    onSuccess: (res) => {
      if (res.status === 200) notifySuccess(res.message ?? 'Transfer started');
      else notifyError(res.message ?? 'Transfer failed');
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const valid = Object.values(form.values).every((v) => v.length > 0);

  return (
    <Stack>
      <PageHeader title="Start Transfer" description="Start a data transfer from a finalized agreement." />
      <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />}>
        Tip: you can start transfers with all fields prefilled directly from{' '}
        <Anchor component={Link} to="/agreements">
          Agreements (cached)
        </Anchor>{' '}
        or{' '}
        <Anchor component={Link} to="/contract-agreements">
          Contract Agreements (live)
        </Anchor>
        . Use this form for manual / advanced transfers.
      </Alert>
      <Card withBorder>
        <Group grow>
          <TextInput label="Connector id" {...form.getInputProps('connector')} />
          <TextInput label="Counter-party address" {...form.getInputProps('counter_party')} />
        </Group>
        <Group grow mt="sm">
          <TextInput label="Contract agreement id" {...form.getInputProps('contract_id')} />
          <TextInput label="Asset id" {...form.getInputProps('asset_id')} />
        </Group>
        <Group justify="flex-end" mt="sm">
          <Button disabled={!valid} loading={transfer.isPending} onClick={() => transfer.mutate()}>
            Start transfer
          </Button>
        </Group>
        {transfer.data && (
          <div style={{ marginTop: 'var(--mantine-spacing-md)' }}>
            <TransferResult result={transfer.data} />
          </div>
        )}
      </Card>
    </Stack>
  );
}
