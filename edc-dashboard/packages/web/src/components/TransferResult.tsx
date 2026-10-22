// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Code, CopyButton, Group, Stack, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconCopy, IconDownload, IconServer } from '@tabler/icons-react';
import type { ApiResult } from '@edc-dashboard/shared';
import { useState } from 'react';
import { edcApi } from '../api';
import { RequestTraces } from './RequestTraces';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';

/** Turn a text payload into a browser download. */
function triggerDownload(text: string, contentType: string) {
  const blob = new Blob([text], { type: contentType || 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'data.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}

/**
 * Renders a transfer result: the message, the EDR endpoint + authorization token
 * (with copy buttons), two "Download" actions — a direct browser fetch and a
 * server-side proxy — and the request traces. Mirrors the legacy agreement modal.
 */
export function TransferResult({ result }: { result: ApiResult }) {
  const [busy, setBusy] = useState<'direct' | 'proxy' | null>(null);
  const edr = (result.data ?? {}) as { endpoint?: string; authorization?: string };
  const hasEdr = Boolean(edr.endpoint && edr.authorization);

  // Direct: the browser fetches the data endpoint itself. Works when the
  // data-plane host is publicly resolvable and CORS-permissive.
  const downloadDirect = async () => {
    if (!edr.endpoint || !edr.authorization) return;
    setBusy('direct');
    try {
      const res = await fetch(edr.endpoint, { headers: { Authorization: edr.authorization } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      triggerDownload(text, res.headers.get('content-type') || 'application/json');
      notifySuccess('Data downloaded (direct)');
    } catch (e) {
      notifyError(errorMessage(e), 'Direct download failed');
    } finally {
      setBusy(null);
    }
  };

  // Proxy: the dashboard backend pulls the data — avoids the browser's
  // CORS/DNS/TLS limits when the data endpoint is internal/custom-CA.
  const downloadProxy = async () => {
    if (!edr.endpoint || !edr.authorization) return;
    setBusy('proxy');
    try {
      const res = await edcApi.pullData(edr.endpoint, edr.authorization);
      if (res.status !== 200) throw new Error(res.message || `HTTP ${res.status}`);
      triggerDownload(res.data, res.contentType || 'application/json');
      notifySuccess('Data downloaded (via server)');
    } catch (e) {
      notifyError(errorMessage(e), 'Server download failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack gap="sm">
      <Alert color={result.status === 200 ? 'green' : 'red'}>{result.message}</Alert>

      {hasEdr && (
        <Group>
          <CopyButton value={edr.endpoint!}>
            {({ copied, copy }) => (
              <Button
                size="xs"
                variant="light"
                leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                onClick={copy}
              >
                {copied ? 'Copied' : 'Copy endpoint'}
              </Button>
            )}
          </CopyButton>
          <CopyButton value={edr.authorization!}>
            {({ copied, copy }) => (
              <Button
                size="xs"
                variant="light"
                leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                onClick={copy}
              >
                {copied ? 'Copied' : 'Copy authorization'}
              </Button>
            )}
          </CopyButton>
          <Tooltip label="Browser fetches the data endpoint directly (needs a publicly reachable host)" withArrow>
            <Button
              size="xs"
              leftSection={<IconDownload size={14} />}
              loading={busy === 'direct'}
              disabled={busy === 'proxy'}
              onClick={() => void downloadDirect()}
            >
              Download (direct)
            </Button>
          </Tooltip>
          <Tooltip label="Dashboard backend pulls the data (works for internal / custom-CA endpoints)" withArrow>
            <Button
              size="xs"
              variant="light"
              leftSection={<IconServer size={14} />}
              loading={busy === 'proxy'}
              disabled={busy === 'direct'}
              onClick={() => void downloadProxy()}
            >
              Download (via server)
            </Button>
          </Tooltip>
        </Group>
      )}

      {result.data != null && (
        <>
          <Text size="xs" fw={700}>
            Data address (EDR)
          </Text>
          <Code block style={{ maxHeight: 260, overflow: 'auto' }}>
            {JSON.stringify(result.data, null, 2)}
          </Code>
        </>
      )}

      <RequestTraces traces={result.requests} />
    </Stack>
  );
}
