// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Card, Center, Group, List, Loader, PasswordInput, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCircleCheck, IconCircleX, IconPlugConnected } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { identityHubApi } from '../../api';
import { PageHeader } from '../../components/PageHeader';
import { errorMessage, notifyError, notifySuccess } from '../../lib/notify';

export function IdentityHubConfigPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['identityhub', 'config'], queryFn: identityHubApi.getConfig });

  const form = useForm({
    initialValues: {
      participantDomain: '',
      participantEdcDomain: '',
      participantDid: '',
      issuerDid: '',
      participantKey: '',
    },
  });

  useEffect(() => {
    if (data) {
      form.setValues({
        participantDomain: data.participantDomain,
        participantEdcDomain: data.participantEdcDomain,
        participantDid: data.participantDid,
        issuerDid: data.issuerDid,
        participantKey: '',
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => identityHubApi.saveConfig(form.values),
    onSuccess: () => {
      notifySuccess('IdentityHub config saved');
      void qc.invalidateQueries({ queryKey: ['identityhub', 'config'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const verify = useMutation({
    mutationFn: () =>
      identityHubApi.verifyConfig({
        participantDomain: form.values.participantDomain,
        participantKey: form.values.participantKey,
      }),
    onError: (e) => notifyError(errorMessage(e)),
  });

  if (isLoading) return <Center py="xl"><Loader /></Center>;

  const result = verify.data;

  return (
    <Stack>
      <PageHeader title="IdentityHub Configuration" description="Connection to the participant Identity Hub." />
      <Card withBorder>
        <Text size="sm" c="dimmed" mb="md">
          Connection to the participant IdentityHub, used by the Participants, Credentials and DID pages.
        </Text>
        <Stack>
          <TextInput
            label="Participant domain"
            description="Base URL of the participant IdentityHub, e.g. https://host/participant-a"
            {...form.getInputProps('participantDomain')}
          />
          <TextInput
            label="Participant EDC domain"
            description="Base URL of the EDC connector for the DSP endpoint"
            {...form.getInputProps('participantEdcDomain')}
          />
          <TextInput label="Participant DID" {...form.getInputProps('participantDid')} />
          <TextInput label="Issuer DID" {...form.getInputProps('issuerDid')} />
          <PasswordInput
            label="Participant API key"
            description={data?.participantKeySet ? 'A key is configured — leave blank to keep it.' : 'x-api-key for the IdentityHub API'}
            {...form.getInputProps('participantKey')}
          />
          <Group justify="flex-end">
            <Button
              variant="light"
              leftSection={<IconPlugConnected size={16} />}
              loading={verify.isPending}
              disabled={!form.values.participantDomain}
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
              title={result.ok ? 'IdentityHub connection OK' : 'IdentityHub connection failed'}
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
