// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Card, Center, Group, List, Loader, Stack, TextInput, Title, Text, ThemeIcon } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCircleCheck, IconCircleX, IconPlugConnected } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { settingsApi } from '../api';
import { PageHeader } from '../components/PageHeader';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

export function SettingsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get });

  const form = useForm({
    initialValues: { basyxServerUrl: '', basyxAuthUrl: '', basyxClientId: '', basyxClientSecretKeyName: '' },
  });

  useEffect(() => {
    if (data) {
      form.setValues({
        basyxServerUrl: data.basyxServerUrl,
        basyxAuthUrl: data.basyxAuthUrl,
        basyxClientId: data.basyxClientId,
        basyxClientSecretKeyName: data.basyxClientSecretKeyName,
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      settingsApi.save({
        basyxServerUrl: form.values.basyxServerUrl,
        basyxAuthUrl: form.values.basyxAuthUrl,
        basyxClientId: form.values.basyxClientId,
        basyxClientSecretKeyName: form.values.basyxClientSecretKeyName,
        participantDomain: '',
        participantEdcDomain: '',
        participantDid: '',
        issuerDid: '',
      }),
    onSuccess: () => {
      notifySuccess('Settings saved');
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const verify = useMutation({
    mutationFn: () =>
      settingsApi.verifyBasyx({
        basyxServerUrl: form.values.basyxServerUrl,
        basyxAuthUrl: form.values.basyxAuthUrl,
        basyxClientId: form.values.basyxClientId,
      }),
    onError: (e) => notifyError(errorMessage(e)),
  });

  if (isLoading) return <Center py="xl"><Loader /></Center>;

  const result = verify.data;

  return (
    <Stack>
      <PageHeader title="Settings" description="BaSyx integration used to pre-fill the asset creation form." />
      <Card withBorder>
        <Title order={5} mb="xs">
          BaSyx AAS integration
        </Title>
        <Text size="sm" c="dimmed" mb="md">
          Used to pre-fill the asset creation form from a BaSyx AAS/Submodel repository.
        </Text>
        <Stack>
          <TextInput label="BaSyx server URL" {...form.getInputProps('basyxServerUrl')} />
          <TextInput label="OAuth2 token URL" {...form.getInputProps('basyxAuthUrl')} />
          <TextInput label="Client ID" {...form.getInputProps('basyxClientId')} />
          <TextInput label="Client secret key name (OpenBao)" {...form.getInputProps('basyxClientSecretKeyName')} />
          <Group justify="flex-end">
            <Button
              variant="light"
              leftSection={<IconPlugConnected size={16} />}
              loading={verify.isPending}
              disabled={!form.values.basyxServerUrl}
              onClick={() => verify.mutate()}
            >
              Verify connection
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          </Group>

          {result && (
            <Alert
              color={result.ok ? 'green' : 'red'}
              icon={result.ok ? <IconCircleCheck size={18} /> : <IconCircleX size={18} />}
              title={result.ok ? 'BaSyx connection OK' : 'BaSyx connection failed'}
            >
              <List spacing="xs" size="sm" center>
                {result.steps.map((s, i) => (
                  <List.Item
                    key={i}
                    icon={
                      <ThemeIcon color={s.ok ? 'green' : 'red'} size={18} radius="xl">
                        {s.ok ? <IconCircleCheck size={12} /> : <IconCircleX size={12} />}
                      </ThemeIcon>
                    }
                  >
                    <Text span fw={600}>
                      {s.name}:
                    </Text>{' '}
                    <Text span style={{ wordBreak: 'break-word' }}>
                      {s.detail}
                    </Text>
                  </List.Item>
                ))}
              </List>
            </Alert>
          )}
        </Stack>
      </Card>
    </Stack>
  );
}
