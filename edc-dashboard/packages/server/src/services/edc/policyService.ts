// SPDX-License-Identifier: Apache-2.0

import type { ApiResult } from '@edc-dashboard/shared';
import axios from 'axios';
import { env } from '../../env.js';
import { headers, querySpec, traced } from './client.js';

export async function getAllPolicy(): Promise<ApiResult> {
  const url = `${env.policyUrl}/request`;
  const t = await traced('POST', url, querySpec(), () => axios.post(url, querySpec(), { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message ?? 'Failed to fetch policy', data: [] };
}

export async function saveNewPolicy(raw: string): Promise<ApiResult> {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, message: 'Policy is not valid JSON', requests: [] };
  }
  const url = env.policyUrl;
  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Policy added successfully', requests: [t.trace] }
    : { status: t.status, message: t.message ?? 'Failed to save new policy', requests: [t.trace] };
}

export async function deletePolicy(id: string): Promise<ApiResult> {
  const url = `${env.policyUrl}/${id}`;
  const t = await traced('DELETE', url, null, () => axios.delete(url, { headers: headers() }));
  return t.ok
    ? { status: 200, data: t.data, requests: [t.trace] }
    : { status: t.status, message: t.message ?? 'Failed to delete policy', requests: [t.trace] };
}
