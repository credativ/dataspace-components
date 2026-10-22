// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Card, Center, Group, List, Loader, PasswordInput, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCircleCheck, IconCircleX, IconPlugConnected } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { configApi } from '../api';
import { PageHeader } from '../components/PageHeader';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

export function ConfigPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['config'], queryFn: configApi.get });

  const form = useForm({
    initialValues: {
      issuerDomain: '',
      issuerAdminDomain: '',
      issuerDid: '',
      issuerKey: '',
    },
  });

  useEffect(() => {
    if (data) {
      form.setValues({
        issuerDomain: data.issuerDomain,
        issuerAdminDomain: data.issuerAdminDomain,
        issuerDid: data.issuerDid,
        issuerKey: '',
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => configApi.save(form.values),
    onSuccess: () => {
      notifySuccess('Issuer config saved');
      void qc.invalidateQueries({ queryKey: ['config'] });
    },
    onError: (e) => notifyError(errorMessage(e)),
  });

  const verify = useMutation({
    mutationFn: () => configApi.verify({ issuerDomain: form.values.issuerDomain, issuerKey: form.values.issuerKey }),
    onError: (e) => notifyError(errorMessage(e)),
  });

  if (isLoading) return <Center py="xl"><Loader /></Center>;

  const result = verify.data;

  return (
    <Stack>
      <PageHeader title="Issuer Configuration" description="Connection to the Issuer Service." />
      <Card withBorder>
        <Text size="sm" c="dimmed" mb="md">
          Connection to the Issuer Service, used by the Issuers, Attestations, Credential Definitions, Holders and
          Issued Credentials pages.
        </Text>
        <Stack>
          <TextInput
            label="Issuer domain"
            description="Base URL of the Issuer Service (identity API), e.g. https://issuer.example.com/issuer"
            {...form.getInputProps('issuerDomain')}
          />
          <TextInput
            label="Issuer admin domain"
            description="Optional separate base URL for the admin API. Leave blank to use the issuer domain."
            {...form.getInputProps('issuerAdminDomain')}
          />
          <TextInput
            label="Issuer DID"
            description="DID of the issuer participant context the admin API operations are scoped to"
            {...form.getInputProps('issuerDid')}
          />
          <PasswordInput
            label="Issuer API key"
            description={data?.issuerKeySet ? 'A key is configured — leave blank to keep it.' : 'x-api-key for the Issuer Service'}
            {...form.getInputProps('issuerKey')}
          />
          <Group justify="flex-end">
            <Button
              variant="light"
              leftSection={<IconPlugConnected size={16} />}
              loading={verify.isPending}
              disabled={!form.values.issuerDomain}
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
              title={result.ok ? 'Issuer Service connection OK' : 'Issuer Service connection failed'}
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
