// SPDX-License-Identifier: Apache-2.0

import type { ApiResult, CreateAssetInput, RequestTrace } from '@edc-dashboard/shared';
import axios from 'axios';
import { v5 as uuidv5 } from 'uuid';
import { env } from '../../env.js';
import { EDC_VOCAB, headers, querySpec, traced } from './client.js';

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
  const url = `${env.assetUrl}/request`;
  const t = await traced('POST', url, querySpec(), () => axios.post(url, querySpec(), { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message, data: [] };
}

/**
 * Delete an asset. The EDC rejects this with 409 Conflict when the asset is
 * still referenced (e.g. by a contract agreement); the reason is surfaced.
 */
export async function deleteAsset(id: string): Promise<ApiResult> {
  const url = `${env.assetUrl}/${id}`;
  const t = await traced('DELETE', url, null, () => axios.delete(url, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Asset deleted successfully' }
    : { status: t.status, message: t.message ?? 'Failed to delete asset' };
}

export async function getSpecificAsset(assetId: string): Promise<ApiResult & { trace: RequestTrace }> {
  const url = `${env.assetUrl}/${assetId}`;
  const t = await traced('GET', url, null, () => axios.get(url, { headers: headers() }));
  return { status: t.ok ? 200 : t.status, data: t.ok ? t.data : 'Internal Server Error', trace: t.trace };
}

export async function updateAsset(asset: unknown): Promise<ApiResult & { trace: RequestTrace }> {
  const url = env.assetUrl;
  const t = await traced('PUT', url, asset, () => axios.put(url, asset, { headers: headers() }));
  return {
    status: t.ok ? 200 : t.status,
    message: t.ok ? 'Asset Updated Successfully' : 'New Asset Load Error',
    trace: t.trace,
  };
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
  const t = await traced('POST', env.assetUrl, body, () =>
    isUpdate
      ? axios.put(env.assetUrl, body, { headers: headers() })
      : axios.post(env.assetUrl, body, { headers: headers() }),
  );
  return t.ok
    ? { status: 200, message: isUpdate ? 'Asset Updated Successfully' : 'Asset Loaded Successfully' }
    : { status: t.status, message: t.message ?? 'Failed to save asset' };
}

/** Create or update an asset from the create-asset form. */
export async function saveAsset(input: CreateAssetInput): Promise<ApiResult> {
  const { body } = buildAssetBody(input);
  return saveAssetBody(body);
}
