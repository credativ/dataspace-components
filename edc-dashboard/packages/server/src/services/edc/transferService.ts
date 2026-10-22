// SPDX-License-Identifier: Apache-2.0

import type { ApiResult, RequestTrace, StartTransferInput, TransferAction } from '@edc-dashboard/shared';
import axios, { type AxiosError } from 'axios';
import { env } from '../../env.js';
import { logger } from '../../lib/logger.js';
import { delay, EDC_VOCAB, errStatus, firstEdcMessage, headers, querySpec, traced } from './client.js';

/** All transfer processes on the connector, straight from the management API. */
export async function getAllTransferProcesses(): Promise<ApiResult> {
  const url = `${env.transferProcessUrl}/request`;
  const t = await traced('POST', url, querySpec(), () => axios.post(url, querySpec(), { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message ?? 'Failed to fetch transfer processes', data: [] };
}

async function startTransferOperation(input: StartTransferInput): Promise<ApiResult & { trace: RequestTrace }> {
  const url = env.transferProcessUrl;
  // EDC 0.14 TransferRequest for an HttpData PULL: the asset is implied by the
  // contract agreement, so no assetId is sent; a dataDestination of type
  // HttpData is required for the provider to provision the EDR data address.
  const body = {
    '@context': { '@vocab': EDC_VOCAB },
    '@type': 'TransferRequest',
    protocol: 'dataspace-protocol-http',
    counterPartyAddress: input.counter_party,
    connectorId: input.connector,
    contractId: input.contract_id,
    transferType: 'HttpData-PULL',
    dataDestination: { type: 'HttpData' },
  };
  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Transfer process started successfully', data: t.data, trace: t.trace }
    : { status: t.status, message: t.message ?? 'Failed to start transfer', data: [], trace: t.trace };
}

/**
 * Fetch the EDR data address for a transfer process. The EDR is provisioned
 * asynchronously once the transfer reaches STARTED, so a single request often
 * races ahead of it (404 "EndpointDataReferenceEntry ... was not found"). Poll
 * with backoff until it materialises or the attempts are exhausted. A 404 is
 * expected here, so we poll quietly and only log the final give-up.
 */
async function getTransferInfo(id: string): Promise<ApiResult & { trace: RequestTrace }> {
  const url = `${env.transferInfoUrl}/${id}/dataaddress`;
  const maxAttempts = 10;
  let lastErr: AxiosError | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await delay(1500);
    try {
      const res = await axios.get(url, { headers: headers() });
      return {
        status: 200,
        message: 'Transfer info collected successfully',
        data: res.data,
        trace: { method: 'GET', url, requestBody: null, responseStatus: res.status, responseData: res.data },
      };
    } catch (e) {
      lastErr = e as AxiosError;
      // 404 means the EDR is not ready yet — keep polling; anything else is terminal.
      if (lastErr.response?.status !== 404) break;
    }
  }
  logger.warn(
    { url, status: lastErr?.response?.status, response: lastErr?.response?.data },
    `Transfer EDR data address unavailable after polling: ${url}`,
  );
  return {
    status: errStatus(lastErr),
    message: firstEdcMessage(lastErr) ?? 'Failed to collect transfer info',
    data: [],
    trace: { method: 'GET', url, requestBody: null, responseStatus: lastErr?.response?.status, responseData: lastErr?.response?.data },
  };
}

export async function startTransferProcess(input: StartTransferInput): Promise<ApiResult> {
  const requests: RequestTrace[] = [];
  try {
    const start = await startTransferOperation(input);
    requests.push(start.trace);
    if (start.status !== 200) {
      return { status: start.status, message: start.message, data: [], requests };
    }
    const id = (start.data as { '@id': string })['@id'];
    const info = await getTransferInfo(id);
    requests.push(info.trace);
    if (info.status !== 200) {
      return { status: info.status, message: info.message, data: [], requests };
    }
    return { status: 200, message: 'Transfer started — data endpoint ready.', data: info.data, requests };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Transfer failed', data: [], requests };
  }
}

/**
 * Trigger a transfer-process state-machine action (terminate/suspend/resume/
 * deprovision) on the EDC management API. terminate/suspend carry a reason.
 */
export async function transferAction(id: string, action: TransferAction, reason?: string): Promise<ApiResult> {
  const url = `${env.transferProcessUrl}/${id}/${action}`;
  const needsReason = action === 'terminate' || action === 'suspend';
  const body = needsReason
    ? { '@context': { '@vocab': EDC_VOCAB }, reason: reason?.trim() || `${action} requested via dashboard` }
    : undefined;
  const t = await traced('POST', url, body ?? null, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: `Transfer ${action} requested.` }
    : { status: t.status, message: t.message ?? `Failed to ${action} transfer` };
}

/**
 * Server-side pull of the transferred data from an EDR data address. Proxying
 * through the backend avoids the browser's CORS/DNS/TLS limitations when the
 * data-plane endpoint is an internal or custom-CA host.
 */
export async function pullTransferData(
  endpoint: string,
  authorization: string,
): Promise<{ status: number; contentType: string; data: string; message?: string }> {
  try {
    const res = await axios.get(endpoint, {
      headers: { Authorization: authorization },
      responseType: 'text',
      transformResponse: (x) => x,
      timeout: 20000,
    });
    return {
      status: 200,
      contentType: String(res.headers['content-type'] ?? 'application/octet-stream'),
      data: typeof res.data === 'string' ? res.data : JSON.stringify(res.data),
    };
  } catch (e) {
    const message = firstEdcMessage(e);
    logger.error({ endpoint, status: errStatus(e) }, `Data pull failed: ${endpoint} → ${message ?? 'unknown error'}`);
    return { status: errStatus(e), contentType: 'text/plain', data: '', message: message ?? 'Failed to pull data' };
  }
}
