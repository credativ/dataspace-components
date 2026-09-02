import type {
  ApiResult,
  BasyxFetchInput,
  CreateAssetInput,
  FetchCatalogInput,
  MetricsDto,
  NegotiateInput,
  NewContractInput,
  RequestTrace,
} from '@edc-dashboard/shared';
import axios, { type AxiosError } from 'axios';
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid';
import { env } from '../env.js';
import { saveAgreement } from './agreementService.js';

const EDC_VOCAB = 'https://w3id.org/edc/v0.0.1/ns/';

function headers() {
  return { 'x-api-key': env.apiKey, 'Content-Type': 'application/json' };
}

function querySpec(limit = 1000) {
  return { '@context': { '@vocab': EDC_VOCAB }, '@type': 'QuerySpec', offset: 0, limit };
}

function errStatus(e: unknown): number {
  const ax = e as AxiosError;
  return ax.response?.status ?? 500;
}

function firstEdcMessage(e: unknown): string | undefined {
  const data = (e as AxiosError).response?.data as unknown;
  if (Array.isArray(data) && data[0] && typeof data[0] === 'object' && 'message' in data[0]) {
    return String((data[0] as { message: unknown }).message);
  }
  return (e as Error).message;
}

/* ------------------------------- assets -------------------------------- */

/**
 * Derive a collision-safe EDC asset @id from the descriptive fields:
 * AAS/Submodel use the globally-unique BaSyx base64 id; everything else a
 * deterministic UUIDv5 from the data endpoint (falling back to the name).
 */
export function deriveAssetId(base64: string, baseUrl: string, name: string): string {
  if (base64) return base64;
  return uuidv5(String(baseUrl || name), env.assetIdNamespace);
}

export async function getAssets(): Promise<ApiResult> {
  try {
    const res = await axios.post(`${env.assetUrl}/request`, querySpec(), { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), data: 'Internal Server Error' };
  }
}

/**
 * Delete an asset. The EDC rejects this with 409 Conflict when the asset is
 * still referenced (e.g. by a contract agreement); the reason is surfaced.
 */
export async function deleteAsset(id: string): Promise<ApiResult> {
  const url = `${env.assetUrl}/${id}`;
  try {
    await axios.delete(url, { headers: headers() });
    return { status: 200, message: 'Asset deleted successfully' };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to delete asset' };
  }
}

/** All transfer processes on the connector, straight from the management API. */
export async function getAllTransferProcesses(): Promise<ApiResult> {
  try {
    const res = await axios.post(`${env.transferProcessUrl}/request`, querySpec(), { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to fetch transfer processes', data: [] };
  }
}

export async function getSpecificAsset(assetId: string): Promise<ApiResult & { trace: RequestTrace }> {
  const url = `${env.assetUrl}/${assetId}`;
  try {
    const res = await axios.get(url, { headers: headers() });
    return {
      status: 200,
      data: res.data,
      trace: { method: 'GET', url, requestBody: null, responseStatus: res.status, responseData: res.data },
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      data: 'Internal Server Error',
      trace: { method: 'GET', url, requestBody: null, responseStatus: ax.response?.status, responseData: ax.response?.data },
    };
  }
}

export async function updateAsset(asset: unknown): Promise<ApiResult & { trace: RequestTrace }> {
  const url = env.assetUrl;
  try {
    const res = await axios.put(url, asset, { headers: headers() });
    return {
      status: 200,
      message: 'Asset Updated Successfully',
      trace: { method: 'PUT', url, requestBody: asset, responseStatus: res.status, responseData: res.data },
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: 'New Asset Load Error',
      trace: { method: 'PUT', url, requestBody: asset, responseStatus: ax.response?.status, responseData: ax.response?.data },
    };
  }
}

/**
 * Build the EDC JSON-LD asset document from the create-asset form. The @id is
 * derived deterministically; oauth2:* fields are only included when an
 * authorization endpoint is set (unsecured data sources need none). Exported so
 * the /assets/preview endpoint can show operators the exact spec that is sent.
 */
export function buildAssetBody(input: CreateAssetInput): { assetId: string; body: Record<string, unknown> } {
  // Advanced override: an explicit @id wins over the derived one.
  const assetId = input.assetId?.trim() || deriveAssetId(input.base64id, input.base_url, input.asset_name);

  const dataAddress: Record<string, unknown> = {
    type: 'HttpData',
    name: input.dataAddressName || 'Repo Url',
    baseUrl: input.base_url,
    proxyPath: input.proxyPath ?? 'false',
    proxyQueryParams: input.proxyQueryParams ?? 'true',
    proxyMethod: input.proxyMethod ?? 'false',
  };
  if (input.authorizationEndpoint) {
    dataAddress['oauth2:tokenUrl'] = input.authorizationEndpoint;
    dataAddress['oauth2:clientId'] = input.clientId;
    dataAddress['oauth2:clientSecretKey'] = input.clientSecretKey;
    dataAddress['oauth2:grantType'] = input.grant_type;
  }

  const body = {
    '@context': { edc: EDC_VOCAB },
    '@id': assetId,
    properties: {
      name: input.asset_name,
      asset_type: input.asset_type,
      idShort: input.idshort,
      base64: input.base64id,
      description: input.description,
      contenttype: input.contenttype || 'application/json',
    },
    dataAddress,
  };
  return { assetId, body };
}

/**
 * Upsert a raw EDC asset JSON-LD document: a pre-flight GET on its @id decides
 * PUT (exists) vs POST (new). Used both by the form flow and the raw-edit flow.
 */
export async function saveAssetBody(body: Record<string, unknown>): Promise<ApiResult> {
  const assetId = String(body['@id'] ?? '');
  if (!assetId) return { status: 400, message: 'Asset body must contain an @id' };

  const existing = await getSpecificAsset(assetId);
  const isUpdate = existing.status === 200;
  try {
    if (isUpdate) {
      await axios.put(env.assetUrl, body, { headers: headers() });
    } else {
      await axios.post(env.assetUrl, body, { headers: headers() });
    }
    return { status: 200, message: isUpdate ? 'Asset Updated Successfully' : 'Asset Loaded Successfully' };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to save asset' };
  }
}

/** Create or update an asset from the create-asset form. */
export async function saveAsset(input: CreateAssetInput): Promise<ApiResult> {
  const { body } = buildAssetBody(input);
  return saveAssetBody(body);
}

/* ------------------------------- policies ------------------------------ */

export async function getAllPolicy(): Promise<ApiResult> {
  try {
    const res = await axios.post(`${env.policyUrl}/request`, querySpec(), { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), message: 'Failed to fetch policy', data: [] };
  }
}

export async function saveNewPolicy(raw: string): Promise<ApiResult> {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, message: 'Policy is not valid JSON', requests: [] };
  }
  const url = env.policyUrl;
  try {
    const res = await axios.post(url, body, { headers: headers() });
    return {
      status: 200,
      message: 'Policy added successfully',
      requests: [{ method: 'POST', url, requestBody: body, responseStatus: res.status, responseData: res.data }],
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: 'Failed to save new policy',
      requests: [{ method: 'POST', url, requestBody: body, responseStatus: ax.response?.status, responseData: ax.response?.data }],
    };
  }
}

export async function deletePolicy(id: string): Promise<ApiResult> {
  const url = `${env.policyUrl}/${id}`;
  try {
    const res = await axios.delete(url, { headers: headers() });
    return {
      status: 200,
      data: res.data,
      requests: [{ method: 'DELETE', url, requestBody: null, responseStatus: res.status, responseData: res.data }],
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: firstEdcMessage(e) ?? 'Failed to delete policy',
      requests: [{ method: 'DELETE', url, requestBody: null, responseStatus: ax.response?.status, responseData: ax.response?.data }],
    };
  }
}

/* ------------------------------ contracts ------------------------------ */

export async function getAllContract(): Promise<ApiResult> {
  try {
    const res = await axios.post(`${env.contractUrl}/request`, querySpec(), { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), message: 'Failed to fetch contract', data: [] };
  }
}

export async function saveNewContract(input: NewContractInput): Promise<ApiResult> {
  const requests: RequestTrace[] = [];

  const assetIds = (Array.isArray(input.asset) ? input.asset : [input.asset]).filter(
    (id) => id !== undefined && id !== null && id !== '',
  );
  if (assetIds.length === 0) {
    return { status: 400, message: 'At least one asset must be selected', requests };
  }

  const criterion = {
    '@type': 'CriterionDto',
    operandLeft: `${EDC_VOCAB}id`,
    operator: assetIds.length > 1 ? 'in' : '=',
    operandRight: assetIds.length > 1 ? assetIds : assetIds[0],
  };

  const body = {
    '@context': { '@vocab': EDC_VOCAB },
    '@id': uuidv4(),
    accessPolicyId: input.policyId,
    contractPolicyId: input.contractId,
    assetsSelector: [criterion],
    createdAt: Math.floor(Date.now() / 1000),
  };

  // Re-persist each mapped asset before creating the contract (mirrors legacy behaviour).
  for (const assetId of assetIds) {
    const info = await getSpecificAsset(assetId);
    requests.push(info.trace);
    if (info.status !== 200) {
      return { status: 500, message: `Mapped asset information retrieval failed for asset ${assetId}`, requests };
    }
    const upd = await updateAsset(info.data);
    requests.push(upd.trace);
    if (upd.status !== 200) {
      return { status: 500, message: `Mapped asset information update failed for asset ${assetId}`, requests };
    }
  }

  const url = env.contractUrl;
  try {
    const res = await axios.post(url, body, { headers: headers() });
    requests.push({ method: 'POST', url, requestBody: body, responseStatus: res.status, responseData: res.data });
    return { status: 200, message: 'Contract added successfully', requests };
  } catch (e) {
    const ax = e as AxiosError;
    requests.push({ method: 'POST', url, requestBody: body, responseStatus: ax.response?.status, responseData: ax.response?.data });
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to create contract', requests };
  }
}

export async function deleteContract(id: string): Promise<ApiResult> {
  const url = `${env.contractUrl}/${id}`;
  try {
    const res = await axios.delete(url, { headers: headers() });
    return {
      status: 200,
      data: res.data,
      requests: [{ method: 'DELETE', url, requestBody: null, responseStatus: res.status, responseData: res.data }],
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: firstEdcMessage(e) ?? 'Failed to delete contract',
      requests: [{ method: 'DELETE', url, requestBody: null, responseStatus: ax.response?.status, responseData: ax.response?.data }],
    };
  }
}

/* -------------------------- catalog & negotiation ---------------------- */

export async function fetchCatalog(input: FetchCatalogInput): Promise<ApiResult> {
  const url = env.catalogUrl;
  const body: Record<string, unknown> = {
    '@context': ['https://w3id.org/edc/connector/management/v0.0.1'],
    '@type': 'CatalogRequest',
    counterPartyAddress: input.address,
    protocol: 'dataspace-protocol-http',
    querySpec: { offset: 0, limit: 50 },
  };
  if (input.counterPartyId) body.counterPartyId = input.counterPartyId;

  try {
    const res = await axios.post(url, body, { headers: headers() });
    return {
      status: 200,
      message: 'Fetch catalog added successfully',
      data: res.data,
      requests: [{ method: 'POST', url, requestBody: body, responseStatus: res.status, responseData: res.data }],
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: firstEdcMessage(e) ?? 'Failed to fetch catalog',
      data: [],
      requests: [{ method: 'POST', url, requestBody: body, responseStatus: ax.response?.status, responseData: ax.response?.data }],
    };
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function negotiateContract(input: NegotiateInput): Promise<ApiResult & { trace?: RequestTrace }> {
  const url = env.contractNegotiationUrl;

  let policy: Record<string, unknown>;
  if (input.fullPolicy) {
    policy = JSON.parse(input.fullPolicy) as Record<string, unknown>;
    if (!policy['@context']) policy['@context'] = 'http://www.w3.org/ns/odrl.jsonld';
    policy['odrl:assigner'] = { '@id': input.assigner };
    policy['odrl:target'] = { '@id': input.asset };
  } else {
    policy = {
      '@context': 'http://www.w3.org/ns/odrl.jsonld',
      '@id': input.policyId,
      '@type': 'odrl:Offer',
      'odrl:assigner': { '@id': input.assigner },
      'odrl:target': { '@id': input.asset },
    };
  }

  const body = {
    '@context': { '@vocab': EDC_VOCAB },
    '@type': 'ContractRequest',
    counterPartyAddress: input.endpoint,
    protocol: 'dataspace-protocol-http',
    policy,
  };

  try {
    const res = await axios.post(url, body, { headers: headers() });
    return {
      status: 200,
      message: 'Contract negotiation process completed successfully',
      data: res.data,
      trace: { method: 'POST', url, requestBody: body, responseStatus: res.status, responseData: res.data },
    };
  } catch (e) {
    const ax = e as AxiosError;
    return {
      status: errStatus(e),
      message: firstEdcMessage(e) ?? 'Contract negotiation failed',
      data: [],
      trace: { method: 'POST', url, requestBody: body, responseStatus: ax.response?.status, responseData: ax.response?.data },
    };
  }
}

const TERMINAL_STATES = ['FINALIZED', 'TERMINATED'];
const POLL_INTERVAL_MS = 2000;
const TIMEOUT_MS = 60000;

export async function getContractAgreement(id: string): Promise<ApiResult & { trace?: RequestTrace }> {
  const url = `${env.contractNegotiationUrl}/${id}`;
  const deadline = Date.now() + TIMEOUT_MS;

  await delay(2000);

  let lastTrace: RequestTrace | undefined;
  while (Date.now() < deadline) {
    try {
      const res = await axios.get(url, { headers: headers() });
      lastTrace = { method: 'GET', url, requestBody: null, responseStatus: res.status, responseData: res.data };
      if (TERMINAL_STATES.includes(res.data?.state)) {
        return { status: 200, message: 'Contract agreement process completed successfully', data: res.data, trace: lastTrace };
      }
    } catch (e) {
      const ax = e as AxiosError;
      lastTrace = { method: 'GET', url, requestBody: null, responseStatus: ax.response?.status, responseData: ax.response?.data };
      return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to poll negotiation', data: [], trace: lastTrace };
    }
    await delay(POLL_INTERVAL_MS);
  }

  const lastState = (lastTrace?.responseData as { state?: string } | undefined)?.state ?? 'unknown';
  return {
    status: 408,
    message: `Contract negotiation did not reach FINALIZED within ${TIMEOUT_MS / 1000}s (last state: ${lastState})`,
    data: [],
    trace: lastTrace,
  };
}

/** Full negotiate flow: request → poll → cache the finalized agreement. */
export async function negotiateProcess(input: NegotiateInput): Promise<ApiResult> {
  const requests: RequestTrace[] = [];
  try {
    const negotiation = await negotiateContract(input);
    if (negotiation.trace) requests.push(negotiation.trace);
    if (negotiation.status !== 200) {
      return { status: negotiation.status, message: negotiation.message, data: [], requests };
    }

    const negotiationId = (negotiation.data as { '@id': string })['@id'];
    const agreement = await getContractAgreement(negotiationId);
    if (agreement.trace) requests.push(agreement.trace);
    if (agreement.status !== 200) {
      return { status: agreement.status, message: agreement.message, data: [], requests };
    }

    const a = agreement.data as Record<string, string>;
    try {
      await saveAgreement({
        agreementId: a['@id']!,
        transferType: 'HttpData-PULL',
        assetId: input.asset,
        contractAgreementId: a.contractAgreementId!,
        counterPartyAddress: a.counterPartyAddress!,
        connectorId: a.counterPartyId!,
        state: a.state!,
        description: input.description ?? null,
      });
    } catch {
      return { status: 500, message: 'Failed to save contract agreement', data: [], requests };
    }

    return { status: agreement.status, message: 'Contract agreement finalized!', data: [], requests };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Negotiation failed', data: [], requests };
  }
}

/** All contract negotiations on the connector, straight from the management API. */
export async function getAllContractNegotiations(): Promise<ApiResult> {
  try {
    const res = await axios.post(`${env.contractNegotiationUrl}/request`, querySpec(), { headers: headers() });
    return { status: 200, data: res.data };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to fetch contract negotiations', data: [] };
  }
}

/** Terminate a contract negotiation (only valid before it reaches a terminal state). */
export async function terminateNegotiation(id: string, reason?: string): Promise<ApiResult> {
  const url = `${env.contractNegotiationUrl}/${id}/terminate`;
  const body = { '@context': { '@vocab': EDC_VOCAB }, '@id': id, reason: reason?.trim() || 'terminated via dashboard' };
  try {
    await axios.post(url, body, { headers: headers() });
    return { status: 200, message: 'Negotiation terminate requested.' };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Failed to terminate negotiation' };
  }
}

/* -------------------------------- BaSyx -------------------------------- */

export interface BaSyxItem {
  idShort: string;
  id: string;
  base64Id: string;
  description: string;
}

export async function fetchBaSyxAssets(input: BasyxFetchInput): Promise<BaSyxItem[]> {
  // OAuth2 client-credentials only when an auth endpoint, client and secret are
  // configured. A BaSyx server running without security (e.g. the e2e test
  // instance) is queried directly.
  const clientSecret = env.basyxClientSecret;
  const headers: Record<string, string> = {};
  if (input.authorizationEndpoint && input.clientId && clientSecret) {
    const tokenRes = await axios.post(
      input.authorizationEndpoint,
      new URLSearchParams({ grant_type: 'client_credentials', client_id: input.clientId, client_secret: clientSecret }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    );
    headers.Authorization = `Bearer ${tokenRes.data.access_token as string}`;
  }

  const endpoint = input.asset_type === 'AAS' ? `${input.basyxUrl}/shells` : `${input.basyxUrl}/submodels`;
  const res = await axios.get(endpoint, { headers });

  const items: Array<Record<string, unknown>> = res.data.result ?? res.data;
  return items.map((item) => {
    const langTexts = (item.description ?? item.displayName ?? []) as Array<{ language: string; text: string }>;
    const descEntry = langTexts.find((d) => d.language === 'en' || d.language === 'en-us') ?? langTexts[0];
    return {
      idShort: String(item.idShort ?? ''),
      id: String(item.id ?? ''),
      base64Id: Buffer.from(String(item.id ?? '')).toString('base64'),
      description: descEntry?.text ?? '',
    };
  });
}

/** Turn any failure into an operator-facing debugging line: URL, HTTP status/body, or network code. */
function describeAxiosError(e: unknown, url: string): string {
  const ax = e as AxiosError;
  if (ax.response) {
    const raw = ax.response.data;
    const body = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : '';
    const snippet = body ? ` Response: ${body.slice(0, 300)}` : '';
    return `${url} → HTTP ${ax.response.status} ${ax.response.statusText ?? ''}.${snippet}`.trim();
  }
  if (ax.code) {
    return `${url} → ${ax.code}: ${ax.message}. Check the URL/host, DNS resolution, TLS/CA trust and that the service is reachable from the dashboard pod.`;
  }
  return `${url} → ${(e as Error).message}`;
}

export interface BaSyxVerifyStep {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Probe a BaSyx server: acquire an OAuth2 token when auth is configured, then
 * reach the AAS repository. Returns per-step results with debugging detail so a
 * failing connection can be diagnosed from the UI.
 */
export async function verifyBaSyxConnection(input: {
  basyxServerUrl: string;
  basyxAuthUrl?: string;
  basyxClientId?: string;
}): Promise<{ ok: boolean; steps: BaSyxVerifyStep[] }> {
  const steps: BaSyxVerifyStep[] = [];
  const authUrl = (input.basyxAuthUrl ?? '').trim();
  const clientId = (input.basyxClientId ?? '').trim();
  const secret = env.basyxClientSecret;
  let bearer: string | undefined;

  if (authUrl && clientId) {
    if (!secret) {
      steps.push({
        name: 'OAuth2 token',
        ok: false,
        detail: `No client secret available in the vault (key "${env.basyxClientSecretKeyName || 'unset'}"). Configure the secret before verifying a secured BaSyx.`,
      });
      return { ok: false, steps };
    }
    try {
      const t0 = Date.now();
      const tokenRes = await axios.post(
        authUrl,
        new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 },
      );
      bearer = tokenRes.data?.access_token;
      if (!bearer) {
        steps.push({ name: 'OAuth2 token', ok: false, detail: `${authUrl} → HTTP ${tokenRes.status} but no "access_token" in the response body.` });
        return { ok: false, steps };
      }
      steps.push({ name: 'OAuth2 token', ok: true, detail: `Token acquired from ${authUrl} (${Date.now() - t0} ms).` });
    } catch (e) {
      steps.push({ name: 'OAuth2 token', ok: false, detail: describeAxiosError(e, authUrl) });
      return { ok: false, steps };
    }
  } else {
    steps.push({ name: 'OAuth2 token', ok: true, detail: 'Skipped — no auth endpoint/client configured (treated as an unsecured BaSyx).' });
  }

  const endpoint = `${input.basyxServerUrl.replace(/\/+$/, '')}/shells`;
  try {
    const reqHeaders: Record<string, string> = {};
    if (bearer) reqHeaders.Authorization = `Bearer ${bearer}`;
    const t0 = Date.now();
    const res = await axios.get(endpoint, { headers: reqHeaders, params: { limit: 1 }, timeout: 10000 });
    const items = res.data?.result ?? res.data;
    const detail = Array.isArray(items)
      ? `GET ${endpoint} → HTTP ${res.status} (${Date.now() - t0} ms), ${items.length > 0 ? 'shells reachable' : 'repository empty but reachable'}.`
      : `GET ${endpoint} → HTTP ${res.status} (${Date.now() - t0} ms), response received.`;
    steps.push({ name: 'AAS repository', ok: true, detail });
    return { ok: true, steps };
  } catch (e) {
    steps.push({ name: 'AAS repository', ok: false, detail: describeAxiosError(e, endpoint) });
    return { ok: false, steps };
  }
}

/* ------------------------------- metrics ------------------------------- */

export async function getEDCMetrics(): Promise<MetricsDto> {
  const spec = querySpec();
  const h = headers();

  const [assetsRes, policiesRes, contractsRes, agreementsRes, transfersRes] = await Promise.allSettled([
    axios.post(`${env.assetUrl}/request`, spec, { headers: h }),
    axios.post(`${env.policyUrl}/request`, spec, { headers: h }),
    axios.post(`${env.contractUrl}/request`, spec, { headers: h }),
    axios.post(env.agreementsUrl, spec, { headers: h }),
    axios.post(`${env.transferProcessUrl}/request`, spec, { headers: h }),
  ]);

  const safeCount = (r: PromiseSettledResult<{ data: unknown }>): number | null =>
    r.status === 'fulfilled' && Array.isArray(r.value.data) ? r.value.data.length : null;

  const transferStatuses: Record<string, number> = {};
  if (transfersRes.status === 'fulfilled' && Array.isArray(transfersRes.value.data)) {
    for (const t of transfersRes.value.data as Array<Record<string, string>>) {
      const state = t.state ?? t['edc:state'] ?? 'UNKNOWN';
      transferStatuses[state] = (transferStatuses[state] ?? 0) + 1;
    }
  }

  return {
    assets: safeCount(assetsRes),
    policies: safeCount(policiesRes),
    contracts: safeCount(contractsRes),
    agreements: safeCount(agreementsRes),
    transferStatuses,
    transferTotal: Object.values(transferStatuses).reduce((a, b) => a + b, 0),
  };
}

/* ------------------------------ did:web -------------------------------- */

export async function resolveDidWeb(did: string): Promise<{ status: number; data: unknown }> {
  const trimmed = did.trim();
  if (!trimmed.startsWith('did:web:')) {
    return { status: 400, data: { error: 'Only did:web DIDs are supported' } };
  }
  try {
    const withoutPrefix = trimmed.slice('did:web:'.length);
    const segments = withoutPrefix.split(':');
    const host = segments[0];
    const path = segments.length > 1 ? `${segments.slice(1).join('/')}/did.json` : '.well-known/did.json';
    const res = await axios.get(`https://${host}/${path}`, { timeout: 10000 });
    return { status: 200, data: res.data };
  } catch (e) {
    const ax = e as AxiosError;
    return { status: ax.response?.status ?? 502, data: { error: (e as Error).message } };
  }
}
