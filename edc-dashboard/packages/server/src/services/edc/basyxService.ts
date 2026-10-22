// SPDX-License-Identifier: Apache-2.0

import type { BasyxFetchInput } from '@edc-dashboard/shared';
import axios from 'axios';
import { env } from '../../env.js';
import { describeAxiosError } from './client.js';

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
  const reqHeaders: Record<string, string> = {};
  if (input.authorizationEndpoint && input.clientId && clientSecret) {
    const tokenRes = await axios.post(
      input.authorizationEndpoint,
      new URLSearchParams({ grant_type: 'client_credentials', client_id: input.clientId, client_secret: clientSecret }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    );
    reqHeaders.Authorization = `Bearer ${tokenRes.data.access_token as string}`;
  }

  const endpoint = input.asset_type === 'AAS' ? `${input.basyxUrl}/shells` : `${input.basyxUrl}/submodels`;
  const res = await axios.get(endpoint, { headers: reqHeaders });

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
        detail: `No client secret available in OpenBao (key "${env.basyxClientSecretKeyName || 'unset'}"). Configure the secret before verifying a secured BaSyx.`,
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
