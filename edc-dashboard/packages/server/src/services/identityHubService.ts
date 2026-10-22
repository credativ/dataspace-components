// SPDX-License-Identifier: Apache-2.0

import axios, { type AxiosError, type Method } from 'axios';
import fs from 'node:fs';
import https from 'node:https';
import { env } from '../env.js';
import { getParticipantConfig, type ParticipantConfig } from './settingsService.js';

export class IdentityHubError extends Error {
  constructor(
    public status: number,
    public detail: unknown,
  ) {
    super(typeof detail === 'string' ? detail : `IdentityHub request failed (${status})`);
  }
}

/** Base64-encode a DID for use in IdentityHub path parameters. */
export function didB64(did: string): string {
  return Buffer.from(did).toString('base64');
}

// Optional mTLS client cert (mirrors the seeder's make_client). Unlike the
// Python seeder we keep TLS verification on — the dashboard already trusts the
// cluster CA via NODE_EXTRA_CA_CERTS.
let httpsAgent: https.Agent | undefined;
function agent(): https.Agent | undefined {
  if (httpsAgent) return httpsAgent;
  if (env.clientCert && env.clientKey) {
    httpsAgent = new https.Agent({
      cert: fs.readFileSync(env.clientCert),
      key: fs.readFileSync(env.clientKey),
      passphrase: env.clientKeyPassword || undefined,
    });
  }
  return httpsAgent;
}

function requireConfig(cfg: ParticipantConfig): void {
  if (!cfg.participantDomain || !cfg.participantKey) {
    throw new IdentityHubError(400, 'Participant domain and API key must be configured first.');
  }
}

async function proxy(method: Method, url: string, key: string, body?: unknown): Promise<unknown> {
  try {
    const res = await axios.request({
      method,
      url,
      data: body,
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      httpsAgent: agent(),
      timeout: 15000,
    });
    return res.data;
  } catch (e) {
    const ax = e as AxiosError;
    if (ax.response) throw new IdentityHubError(ax.response.status, ax.response.data);
    if (ax.code === 'ECONNABORTED') throw new IdentityHubError(504, `Connection timed out: ${url}`);
    throw new IdentityHubError(502, `Cannot reach participant service at ${url}: ${ax.message}`);
  }
}

function identityBase(cfg: ParticipantConfig): string {
  return `${cfg.participantDomain}/api/identity/v1alpha/participants`;
}

/* ------------------------------ verify -------------------------------- */

/** Operator-facing debugging line for a failed HTTP call: URL, status/body or network code. */
function describeError(e: unknown, url: string): string {
  const ax = e as AxiosError;
  if (ax.response) {
    const raw = ax.response.data;
    const body = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : '';
    return `${url} → HTTP ${ax.response.status} ${ax.response.statusText ?? ''}.${body ? ` Response: ${body.slice(0, 300)}` : ''}`.trim();
  }
  if (ax.code) {
    return `${url} → ${ax.code}: ${ax.message}. Check the domain/host, DNS resolution, TLS/CA trust and that the IdentityHub is reachable from the dashboard pod.`;
  }
  return `${url} → ${(e as Error).message}`;
}

export interface IhVerifyStep {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Probe the participant IdentityHub: call the participants endpoint with the API
 * key and report the outcome with debugging detail. The key defaults to the
 * stored one when the caller leaves it blank (write-only key UX).
 */
export async function verifyIdentityHubConnection(input: {
  participantDomain: string;
  participantKey?: string;
}): Promise<{ ok: boolean; steps: IhVerifyStep[] }> {
  const steps: IhVerifyStep[] = [];
  const domain = input.participantDomain.trim().replace(/\/+$/, '');
  const stored = await getParticipantConfig();
  const key = (input.participantKey ?? '').trim() || stored.participantKey;

  if (!key) {
    steps.push({ name: 'API key', ok: false, detail: 'No participant API key available. Enter the x-api-key or save one before verifying.' });
    return { ok: false, steps };
  }
  steps.push({ name: 'API key', ok: true, detail: input.participantKey?.trim() ? 'Using the key from the form.' : 'Using the stored key.' });

  const url = `${domain}/api/identity/v1alpha/participants`;
  try {
    const t0 = Date.now();
    const res = await axios.get(url, {
      headers: { 'x-api-key': key },
      httpsAgent: agent(),
      timeout: 15000,
    });
    const n = Array.isArray(res.data) ? res.data.length : undefined;
    steps.push({
      name: 'IdentityHub API',
      ok: true,
      detail: `GET ${url} → HTTP ${res.status} (${Date.now() - t0} ms)${n !== undefined ? `, ${n} participant context(s)` : ''}.`,
    });
    return { ok: true, steps };
  } catch (e) {
    steps.push({ name: 'IdentityHub API', ok: false, detail: describeError(e, url) });
    return { ok: false, steps };
  }
}

/* ------------------------------- participants -------------------------- */

export async function listParticipants(): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  return proxy('GET', identityBase(cfg), cfg.participantKey);
}

export async function createParticipant(body: unknown): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  return proxy('POST', `${identityBase(cfg)}/`, cfg.participantKey, body);
}

export async function deleteParticipant(participantId: string): Promise<void> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  await proxy('DELETE', `${identityBase(cfg)}/${didB64(participantId)}`, cfg.participantKey);
}

/* ------------------------------- credentials -------------------------- */

/**
 * Whether a credential belongs to the given participant DID. The IdentityHub API
 * may return all credentials when a super-user key is used, so we filter client-
 * side: prefer participantContextId, fall back to the VC credentialSubject id.
 * Ported from participant-seeder's _belongs_to_participant.
 */
export function belongsToParticipant(cred: Record<string, any>, participantDid: string): boolean {
  const ctx = cred?.participantContextId;
  if (ctx !== undefined && ctx !== null) return ctx === participantDid;

  let vcCred = cred?.verifiableCredential?.credential ?? {};
  if (!vcCred || Object.keys(vcCred).length === 0) vcCred = cred?.credential ?? {};
  const subject = vcCred?.credentialSubject;
  if (!subject || (typeof subject === 'object' && Object.keys(subject).length === 0)) return true;

  if (Array.isArray(subject)) return subject.some((s) => s?.id === participantDid);
  const holder = subject?.id;
  if (holder === undefined || holder === null) return true;
  return holder === participantDid;
}

export async function listCredentials(participantId: string): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  const url = `${identityBase(cfg)}/${didB64(participantId)}/credentials`;
  const data = await proxy('GET', url, cfg.participantKey);
  if (Array.isArray(data)) {
    return data.filter((c) => belongsToParticipant(c as Record<string, unknown>, participantId));
  }
  return data;
}

/** Substitute the seeder's placeholders into a credential-request body. */
export function substitutePlaceholders(body: unknown, cfg: ParticipantConfig): unknown {
  const b64Participant = cfg.participantDid ? didB64(cfg.participantDid) : '';
  let raw = JSON.stringify(body);
  raw = raw.split('${ISSUER_DID}').join(cfg.issuerDid);
  raw = raw.split('${PARTICIPANT_DID}').join(cfg.participantDid);
  raw = raw.split('${PARTICIPANT_DID_BASE64}').join(b64Participant);
  raw = raw.split('${PARTICIPANT_DOMAIN}').join(cfg.participantDomain);
  return JSON.parse(raw);
}

export async function requestCredential(participantId: string, body: unknown): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  const payload = substitutePlaceholders(body, cfg);
  const url = `${identityBase(cfg)}/${didB64(participantId)}/credentials/request`;
  const data = await proxy('POST', url, cfg.participantKey, payload);
  return data || { status: 'submitted' };
}

/* ------------------------------- DID documents ------------------------ */

export async function queryDids(participantId: string): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  const url = `${identityBase(cfg)}/${didB64(participantId)}/dids/query`;
  const data = await proxy('POST', url, cfg.participantKey, { filterExpression: [] });
  if (Array.isArray(data)) {
    return data.filter((d) => (d as { id?: string })?.id === participantId);
  }
  return data;
}

export async function patchDidEndpoint(participantId: string, did: string, body: unknown): Promise<unknown> {
  const cfg = await getParticipantConfig();
  requireConfig(cfg);
  const url = `${identityBase(cfg)}/${didB64(participantId)}/dids/${didB64(did)}/endpoints`;
  const data = await proxy('PATCH', url, cfg.participantKey, body);
  return data || { status: 'updated' };
}
