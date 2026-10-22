// SPDX-License-Identifier: Apache-2.0

import type { ApiResult, FetchCatalogInput } from '@edc-dashboard/shared';
import axios from 'axios';
import { env } from '../../env.js';
import { headers, traced } from './client.js';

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

  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Fetch catalog added successfully', data: t.data, requests: [t.trace] }
    : { status: t.status, message: t.message ?? 'Failed to fetch catalog', data: [], requests: [t.trace] };
}
