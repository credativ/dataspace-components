// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Card, Center, PasswordInput, Stack, TextInput, Title, useComputedColorScheme } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { authApi } from '../api';
import { useAuth } from '../auth';
import { errorMessage } from '../lib/notify';
import { BASE_PATH } from '../config';

export function LoginPage() {
  const { user, isLoading, refresh } = useAuth();
  const navigate = useNavigate();
  const computedColorScheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const form = useForm({
    initialValues: { email: '', password: '' },
    validate: {
      email: (v) => (/^\S+@\S+$/.test(v) ? null : 'Invalid email'),
      password: (v) => (v.length > 0 ? null : 'Required'),
    },
  });

  if (!isLoading && user) return <Navigate to="/" replace />;

  const submit = form.onSubmit(async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      await authApi.login(values.email, values.password);
      await refresh();
      navigate('/', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Center h="100vh">
      <Card withBorder shadow="sm" w={380} p="xl">
        <Center mb="lg">
          <div
            style={{
              background: computedColorScheme === 'dark' ? '#ffffff' : 'transparent',
              padding: computedColorScheme === 'dark' ? '6px 12px' : 0,
              borderRadius: 8,
            }}
          >
            <img src={`${BASE_PATH}/credativ-logo.png`} alt="credativ" style={{ height: 40, width: 'auto', display: 'block' }} />
          </div>
        </Center>
        <Title order={3} mb="md" ta="center">
          Issuer Dashboard
        </Title>
        <form onSubmit={submit}>
          <Stack>
            <TextInput label="Email" {...form.getInputProps('email')} />
            <PasswordInput label="Password" {...form.getInputProps('password')} />
            {error && (
              <Alert color="red" icon={<IconAlertCircle size={16} />} p="xs">
                {error}
              </Alert>
            )}
            <Button type="submit" loading={submitting} fullWidth>
              Sign in
            </Button>
          </Stack>
        </form>
      </Card>
    </Center>
  );
}
