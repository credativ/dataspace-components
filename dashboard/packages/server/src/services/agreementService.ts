import type { AgreementDto, ApiResult, RequestTrace, StartTransferInput, TransferAction } from '@edc-dashboard/shared';
import axios, { type AxiosError } from 'axios';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { contractAgreements, type ContractAgreementRow } from '../db/schema.js';
import { env } from '../env.js';

const EDC_VOCAB = 'https://w3id.org/edc/v0.0.1/ns/';

function headers() {
  return { 'x-api-key': env.apiKey, 'Content-Type': 'application/json' };
}

function errStatus(e: unknown): number {
  return (e as AxiosError).response?.status ?? 500;
}

function firstEdcMessage(e: unknown): string | undefined {
  const data = (e as AxiosError).response?.data as unknown;
  if (Array.isArray(data) && data[0] && typeof data[0] === 'object' && 'message' in data[0]) {
    return String((data[0] as { message: unknown }).message);
  }
  return (e as Error).message;
}

function toDto(row: ContractAgreementRow): AgreementDto {
  return {
    id: row.id,
    transfer_type: row.transferType,
    asset_id: row.assetId,
    contract_agreement_id: row.contractAgreementId,
    counter_party_address: row.counterPartyAddress,
    connector_id: row.connectorId,
    state: row.state,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface SaveAgreementInput {
  agreementId: string;
  transferType: string;
  assetId: string;
  contractAgreementId: string;
  counterPartyAddress: string;
  connectorId: string;
  state: string;
  description: string | null;
}

export async function saveAgreement(input: SaveAgreementInput): Promise<void> {
  await db.insert(contractAgreements).values({
    agreementId: input.agreementId,
    transferType: input.transferType,
    assetId: input.assetId,
    contractAgreementId: input.contractAgreementId,
    counterPartyAddress: input.counterPartyAddress,
    connectorId: input.connectorId,
    state: input.state,
    description: input.description,
  });
}

export async function getAllAgreement(): Promise<AgreementDto[]> {
  const rows = await db.select().from(contractAgreements).orderBy(desc(contractAgreements.createdAt));
  return rows.map(toDto);
}

export async function deleteAgreement(id: string): Promise<boolean> {
  const rows = await db.delete(contractAgreements).where(eq(contractAgreements.id, id)).returning({ id: contractAgreements.id });
  return rows.length > 0;
}

/** Live contract agreements straight from the EDC connector. */
export async function getAllContractAgreements(): Promise<ApiResult> {
  const body = { '@context': { '@vocab': EDC_VOCAB }, '@type': 'QuerySpec', offset: 0, limit: 50 };
  try {
    const res = await axios.post(env.agreementsUrl, body, { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), message: 'Failed to fetch contract agreements', data: [] };
  }
}

/* ------------------------------ transfers ------------------------------ */

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
  try {
    const res = await axios.post(url, body, { headers: headers() });
    return {
      status: 200,
      message: 'Transfer process started successfully',
      data: res.data,
      trace: { method: 'POST', url, requestBody: body, responseStatus: res.status, responseData: res.data },
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: firstEdcMessage(e) ?? 'Failed to start transfer',
      data: [],
      trace: { method: 'POST', url, requestBody: body, responseStatus: ax.response?.status, responseData: ax.response?.data },
    };
  }
}

/**
 * Fetch the EDR data address for a transfer process. The EDR is provisioned
 * asynchronously once the transfer reaches STARTED, so a single request often
 * races ahead of it (404 "EndpointDataReferenceEntry ... was not found"). Poll
 * with backoff until it materialises or the attempts are exhausted.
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
  try {
    await axios.post(url, body, { headers: headers() });
    return { status: 200, message: `Transfer ${action} requested.` };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? `Failed to ${action} transfer` };
  }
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
    return { status: errStatus(e), contentType: 'text/plain', data: '', message: firstEdcMessage(e) ?? 'Failed to pull data' };
  }
}
