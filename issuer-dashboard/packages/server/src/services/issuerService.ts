// SPDX-License-Identifier: Apache-2.0

import axios, { type AxiosError, type Method } from 'axios';
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import { env } from '../env.js';
import { getIssuerConfig, type IssuerConfig } from './settingsService.js';

export class IssuerError extends Error {
  constructor(
    public status: number,
    public detail: unknown,
  ) {
    super(typeof detail === 'string' ? detail : `Issuer Service request failed (${status})`);
  }
}

/** Base64-encode a DID for use in Issuer Service path parameters. */
export function didB64(did: string): string {
  return Buffer.from(did).toString('base64');
}

// Build the HTTPS agent once: trust an optional extra CA PEM on top of the
// system bundle (for self-signed test clusters), plus an optional mTLS client
// cert. Unlike the Python seeder we keep TLS verification on.
let httpsAgent: https.Agent | undefined;
function agent(): https.Agent {
  if (httpsAgent) return httpsAgent;
  const options: https.AgentOptions = {};
  if (env.issuerCaCertPem) {
    options.ca = [...tls.rootCertificates, env.issuerCaCertPem];
  }
  if (env.clientCert && env.clientKey) {
    options.cert = fs.readFileSync(env.clientCert);
    options.key = fs.readFileSync(env.clientKey);
    if (env.clientKeyPassword) options.passphrase = env.clientKeyPassword;
  }
  httpsAgent = new https.Agent(options);
  return httpsAgent;
}

function requireConfig(cfg: IssuerConfig): void {
  if (!cfg.issuerDomain || !cfg.issuerKey) {
    throw new IssuerError(400, 'Issuer domain and API key must be configured first.');
  }
}

function trimUrl(u: string): string {
  return u.replace(/\/+$/, '');
}

/** Identity API base — issuer participant contexts ("issuers"). */
function identityBase(cfg: IssuerConfig): string {
  return `${trimUrl(cfg.issuerDomain)}/api/identity/v1alpha/participants`;
}

/** Admin API base, scoped to the issuer DID. Falls back to the identity domain. */
function adminBase(cfg: IssuerConfig): string {
  const domain = trimUrl(cfg.issuerAdminDomain || cfg.issuerDomain);
  return `${domain}/api/admin/v1alpha/participants/${didB64(cfg.issuerDid)}`;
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
    if (ax.response) throw new IssuerError(ax.response.status, ax.response.data);
    if (ax.code === 'ECONNABORTED') throw new IssuerError(504, `Connection timed out: ${url}`);
    throw new IssuerError(502, `Cannot reach Issuer Service at ${url}: ${ax.message}`);
  }
}

/* --------------------------------- verify -------------------------------- */

/** Operator-facing debugging line for a failed HTTP call. */
function describeError(e: unknown, url: string): string {
  const ax = e as AxiosError;
  if (ax.response) {
    const raw = ax.response.data;
    const body = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : '';
    return `${url} → HTTP ${ax.response.status} ${ax.response.statusText ?? ''}.${body ? ` Response: ${body.slice(0, 300)}` : ''}`.trim();
  }
  if (ax.code) {
    return `${url} → ${ax.code}: ${ax.message}. Check the domain/host, DNS resolution, TLS/CA trust and that the Issuer Service is reachable from the dashboard pod.`;
  }
  return `${url} → ${(e as Error).message}`;
}

export interface VerifyStep {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Probe the Issuer Service: call the identity participants endpoint with the API
 * key and report the outcome with debugging detail. The key defaults to the
 * stored one when the caller leaves it blank (write-only key UX).
 */
export async function verifyIssuerConnection(input: {
  issuerDomain: string;
  issuerKey?: string;
}): Promise<{ ok: boolean; steps: VerifyStep[] }> {
  const steps: VerifyStep[] = [];
  const domain = trimUrl(input.issuerDomain.trim());
  const stored = await getIssuerConfig();
  const key = (input.issuerKey ?? '').trim() || stored.issuerKey;

  if (!key) {
    steps.push({ name: 'API key', ok: false, detail: 'No Issuer Service API key available. Enter the x-api-key or save one before verifying.' });
    return { ok: false, steps };
  }
  steps.push({ name: 'API key', ok: true, detail: input.issuerKey?.trim() ? 'Using the key from the form.' : 'Using the stored key.' });

  const url = `${domain}/api/identity/v1alpha/participants`;
  try {
    const t0 = Date.now();
    const res = await axios.get(url, { headers: { 'x-api-key': key }, httpsAgent: agent(), timeout: 15000 });
    const n = Array.isArray(res.data) ? res.data.length : undefined;
    steps.push({
      name: 'Issuer Service API',
      ok: true,
      detail: `GET ${url} → HTTP ${res.status} (${Date.now() - t0} ms)${n !== undefined ? `, ${n} participant context(s)` : ''}.`,
    });
    return { ok: true, steps };
  } catch (e) {
    steps.push({ name: 'Issuer Service API', ok: false, detail: describeError(e, url) });
    return { ok: false, steps };
  }
}

/* -------------------------------- issuers -------------------------------- */

export async function listIssuers(): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('GET', identityBase(cfg), cfg.issuerKey);
}

export async function createIssuer(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${identityBase(cfg)}/`, cfg.issuerKey, body);
}

export async function deleteIssuer(participantId: string): Promise<void> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  await proxy('DELETE', `${identityBase(cfg)}/${didB64(participantId)}`, cfg.issuerKey);
}

/* ------------------------------ attestations ----------------------------- */

/** Some admin IDs are opaque; base64-encode only DID-like ids (containing ':'). */
function encodeAdminId(id: string): string {
  return id.includes(':') ? didB64(id) : id;
}

export async function listAttestations(): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/attestations/query`, cfg.issuerKey, { limit: 100, offset: 0 });
}

export async function createAttestation(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/attestations`, cfg.issuerKey, body);
}

export async function deleteAttestation(id: string): Promise<void> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  await proxy('DELETE', `${adminBase(cfg)}/attestations/${encodeAdminId(id)}`, cfg.issuerKey);
}

/* -------------------------- credential definitions ----------------------- */

export async function listCredentialDefinitions(): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/credentialdefinitions/query`, cfg.issuerKey, { limit: 100, offset: 0 });
}

export async function createCredentialDefinition(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/credentialdefinitions`, cfg.issuerKey, body);
}

export async function updateCredentialDefinition(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  const data = await proxy('PUT', `${adminBase(cfg)}/credentialdefinitions`, cfg.issuerKey, body);
  return data || { status: 'updated' };
}

export async function deleteCredentialDefinition(id: string): Promise<void> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  await proxy('DELETE', `${adminBase(cfg)}/credentialdefinitions/${encodeAdminId(id)}`, cfg.issuerKey);
}

/* --------------------------- issued credentials -------------------------- */

export async function listIssuedCredentials(): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  const data = await proxy('POST', `${adminBase(cfg)}/credentials/query`, cfg.issuerKey, { limit: 200, offset: 0 });
  // Filter out internal BitStringStatusList credentials (revocation lists).
  if (Array.isArray(data)) {
    return data.filter((item) => {
      const types = (item as { credential?: { type?: unknown } })?.credential?.type;
      return !(Array.isArray(types) && types.includes('BitstringStatusList'));
    });
  }
  return data;
}

/* -------------------------------- holders -------------------------------- */

export async function listHolders(): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/holders/query`, cfg.issuerKey, { limit: 100, offset: 0 });
}

export async function createHolder(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  return proxy('POST', `${adminBase(cfg)}/holders`, cfg.issuerKey, body);
}

export async function updateHolder(body: unknown): Promise<unknown> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  const data = await proxy('PUT', `${adminBase(cfg)}/holders`, cfg.issuerKey, body);
  return data || { status: 'updated' };
}

export async function deleteHolder(holderId: string): Promise<void> {
  const cfg = await getIssuerConfig();
  requireConfig(cfg);
  // The admin API uses percent-encoded holder IDs for individual lookups.
  const encoded = holderId.replace(/:/g, '%3A').replace(/\//g, '%2F');
  try {
    await proxy('DELETE', `${adminBase(cfg)}/holders/${encoded}`, cfg.issuerKey);
  } catch (e) {
    if (e instanceof IssuerError && e.status === 405) {
      throw new IssuerError(
        501,
        'The Issuer Service does not support deleting holders (HTTP 405 Method Not Allowed).',
      );
    }
    throw e;
  }
}
