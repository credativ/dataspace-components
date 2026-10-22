// SPDX-License-Identifier: Apache-2.0

import type { ApiResult, NewContractInput, RequestTrace } from '@edc-dashboard/shared';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../env.js';
import { getSpecificAsset, updateAsset } from './assetService.js';
import { EDC_VOCAB, headers, querySpec, traced } from './client.js';

export async function getAllContract(): Promise<ApiResult> {
  const url = `${env.contractUrl}/request`;
  const t = await traced('POST', url, querySpec(), () => axios.post(url, querySpec(), { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message ?? 'Failed to fetch contract', data: [] };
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
  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  requests.push(t.trace);
  return t.ok
    ? { status: 200, message: 'Contract added successfully', requests }
    : { status: t.status, message: t.message ?? 'Failed to create contract', requests };
}

export async function deleteContract(id: string): Promise<ApiResult> {
  const url = `${env.contractUrl}/${id}`;
  const t = await traced('DELETE', url, null, () => axios.delete(url, { headers: headers() }));
  return t.ok
    ? { status: 200, data: t.data, requests: [t.trace] }
    : { status: t.status, message: t.message ?? 'Failed to delete contract', requests: [t.trace] };
}
