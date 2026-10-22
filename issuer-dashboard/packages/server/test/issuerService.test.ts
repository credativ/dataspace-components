// SPDX-License-Identifier: Apache-2.0

import axios from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IssuerError,
  createIssuer,
  deleteAttestation,
  deleteHolder,
  deleteIssuer,
  didB64,
  listAttestations,
  listIssuedCredentials,
  listIssuers,
  updateCredentialDefinition,
  updateHolder,
  verifyIssuerConnection,
} from '../src/services/issuerService.js';
import { getIssuerConfig, type IssuerConfig } from '../src/services/settingsService.js';

vi.mock('axios', () => ({ default: { request: vi.fn(), get: vi.fn() } }));
vi.mock('../src/services/settingsService.js', () => ({ getIssuerConfig: vi.fn() }));

const request = vi.mocked(axios.request);
const get = vi.mocked(axios.get);

const ISSUER_DID = 'did:web:issuer.example';
const baseConfig: IssuerConfig = {
  issuerKey: 'stored-key',
  issuerDomain: 'https://issuer.example/',
  issuerAdminDomain: '',
  issuerDid: ISSUER_DID,
};

function useConfig(overrides: Partial<IssuerConfig> = {}): void {
  vi.mocked(getIssuerConfig).mockResolvedValue({ ...baseConfig, ...overrides });
}

/** The axios request config of the n-th proxied call. */
function call(n = 0) {
  return request.mock.calls[n]![0];
}

beforeEach(() => {
  vi.resetAllMocks();
  useConfig();
  request.mockResolvedValue({ data: [] });
});

describe('URL construction', () => {
  it('builds the identity API URL and strips trailing slashes from the domain', async () => {
    await listIssuers();
    expect(call()).toMatchObject({
      method: 'GET',
      url: 'https://issuer.example/api/identity/v1alpha/participants',
      headers: { 'x-api-key': 'stored-key' },
    });
  });

  it('scopes the admin API to the base64-encoded issuer DID and falls back to the identity domain', async () => {
    await listAttestations();
    expect(call()).toMatchObject({
      method: 'POST',
      url: `https://issuer.example/api/admin/v1alpha/participants/${didB64(ISSUER_DID)}/attestations/query`,
      data: { limit: 100, offset: 0 },
    });
  });

  it('uses the separate admin domain when configured', async () => {
    useConfig({ issuerAdminDomain: 'https://admin.example//' });
    await listAttestations();
    expect(call().url).toBe(
      `https://admin.example/api/admin/v1alpha/participants/${didB64(ISSUER_DID)}/attestations/query`,
    );
  });

  it('posts new issuers to the identity collection with the given body', async () => {
    const body = { participantId: 'did:web:new' };
    await createIssuer(body);
    expect(call()).toMatchObject({
      method: 'POST',
      url: 'https://issuer.example/api/identity/v1alpha/participants/',
      data: body,
    });
  });

  it('base64-encodes the participant id when deleting an issuer', async () => {
    await deleteIssuer('did:web:old');
    expect(call()).toMatchObject({
      method: 'DELETE',
      url: `https://issuer.example/api/identity/v1alpha/participants/${didB64('did:web:old')}`,
    });
  });

  it('base64-encodes DID-like admin ids and leaves opaque ids unchanged', async () => {
    await deleteAttestation('did:web:attestation');
    await deleteAttestation('membership-attestation-1');
    expect(call(0).url).toMatch(new RegExp(`/attestations/${didB64('did:web:attestation')}$`));
    expect(call(1).url).toMatch(/\/attestations\/membership-attestation-1$/);
  });
});

describe('configuration check', () => {
  it.each([
    ['API key', { issuerKey: '' }],
    ['domain', { issuerDomain: '' }],
  ])('rejects with 400 and does not call upstream when the %s is missing', async (_, overrides) => {
    useConfig(overrides);
    await expect(listIssuers()).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('upstream error mapping', () => {
  it('passes through the upstream HTTP status and body', async () => {
    request.mockRejectedValue({ response: { status: 404, data: { error: 'not found' } } });
    const err = await listIssuers().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IssuerError);
    expect(err).toMatchObject({ status: 404, detail: { error: 'not found' } });
  });

  it('maps a timeout to 504', async () => {
    request.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' });
    await expect(listIssuers()).rejects.toMatchObject({ status: 504 });
  });

  it('maps other network errors to 502 and names the URL', async () => {
    request.mockRejectedValue({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' });
    const err = (await listIssuers().catch((e: unknown) => e)) as IssuerError;
    expect(err.status).toBe(502);
    expect(err.message).toContain('https://issuer.example/api/identity/v1alpha/participants');
    expect(err.message).toContain('connect ECONNREFUSED');
  });
});

describe('deleteHolder', () => {
  it('percent-encodes colons and slashes in the holder id', async () => {
    await deleteHolder('did:web:host:holder/a');
    expect(call().url).toMatch(/\/holders\/did%3Aweb%3Ahost%3Aholder%2Fa$/);
  });

  it('turns an upstream 405 into a 501 with an explanation', async () => {
    request.mockRejectedValue({ response: { status: 405, data: '' } });
    const err = (await deleteHolder('did:web:holder').catch((e: unknown) => e)) as IssuerError;
    expect(err.status).toBe(501);
    expect(err.message).toContain('does not support deleting holders');
  });

  it('keeps other upstream errors unchanged', async () => {
    request.mockRejectedValue({ response: { status: 500, data: 'boom' } });
    await expect(deleteHolder('did:web:holder')).rejects.toMatchObject({ status: 500, detail: 'boom' });
  });
});

describe('listIssuedCredentials', () => {
  it('filters out BitstringStatusList credentials and keeps all others', async () => {
    const membership = { credential: { type: ['VerifiableCredential', 'MembershipCredential'] } };
    const statusList = { credential: { type: ['VerifiableCredential', 'BitstringStatusList'] } };
    const untyped = { id: 'no-credential-field' };
    request.mockResolvedValue({ data: [membership, statusList, untyped] });

    expect(await listIssuedCredentials()).toEqual([membership, untyped]);
    expect(call().data).toEqual({ limit: 200, offset: 0 });
  });

  it('returns non-array responses unchanged', async () => {
    request.mockResolvedValue({ data: { unexpected: true } });
    expect(await listIssuedCredentials()).toEqual({ unexpected: true });
  });
});

describe('updates', () => {
  it.each([
    ['updateHolder', updateHolder, '/holders'],
    ['updateCredentialDefinition', updateCredentialDefinition, '/credentialdefinitions'],
  ])('%s falls back to a status object when upstream returns no body', async (_, update, path) => {
    request.mockResolvedValue({ data: '' });
    expect(await update({ id: 'x' })).toEqual({ status: 'updated' });
    expect(call()).toMatchObject({ method: 'PUT', data: { id: 'x' } });
    expect(call().url).toMatch(new RegExp(`${path}$`));
  });

  it('returns the upstream body when present', async () => {
    request.mockResolvedValue({ data: { id: 'x', updated: true } });
    expect(await updateHolder({ id: 'x' })).toEqual({ id: 'x', updated: true });
  });
});

describe('IssuerError', () => {
  it('uses a string detail as message and a generic message otherwise', () => {
    expect(new IssuerError(400, 'bad input').message).toBe('bad input');
    expect(new IssuerError(503, { a: 1 }).message).toBe('Issuer Service request failed (503)');
  });
});

describe('verifyIssuerConnection', () => {
  const domain = 'https://issuer.example/';
  const url = 'https://issuer.example/api/identity/v1alpha/participants';

  it('fails without calling upstream when no key is available', async () => {
    useConfig({ issuerKey: '' });
    const result = await verifyIssuerConnection({ issuerDomain: domain, issuerKey: '  ' });
    expect(result.ok).toBe(false);
    expect(result.steps).toEqual([expect.objectContaining({ name: 'API key', ok: false })]);
    expect(get).not.toHaveBeenCalled();
  });

  it('prefers the key from the form over the stored key', async () => {
    get.mockResolvedValue({ status: 200, data: [] });
    const result = await verifyIssuerConnection({ issuerDomain: domain, issuerKey: 'form-key' });
    expect(get.mock.calls[0]![1]).toMatchObject({ headers: { 'x-api-key': 'form-key' } });
    expect(result.steps[0]!.detail).toBe('Using the key from the form.');
  });

  it('falls back to the stored key and reports the participant count', async () => {
    get.mockResolvedValue({ status: 200, data: [{}, {}] });
    const result = await verifyIssuerConnection({ issuerDomain: domain });
    expect(get.mock.calls[0]![0]).toBe(url);
    expect(get.mock.calls[0]![1]).toMatchObject({ headers: { 'x-api-key': 'stored-key' } });
    expect(result.ok).toBe(true);
    expect(result.steps[0]!.detail).toBe('Using the stored key.');
    expect(result.steps[1]!.detail).toContain('2 participant context(s)');
  });

  it('reports HTTP errors with URL, status and response body', async () => {
    get.mockRejectedValue({ response: { status: 401, statusText: 'Unauthorized', data: { message: 'bad key' } } });
    const result = await verifyIssuerConnection({ issuerDomain: domain });
    expect(result.ok).toBe(false);
    expect(result.steps[1]).toMatchObject({ name: 'Issuer Service API', ok: false });
    expect(result.steps[1]!.detail).toContain(`${url} → HTTP 401 Unauthorized`);
    expect(result.steps[1]!.detail).toContain('bad key');
  });

  it('reports network errors with their error code', async () => {
    get.mockRejectedValue({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND issuer.example' });
    const result = await verifyIssuerConnection({ issuerDomain: domain });
    expect(result.steps[1]!.detail).toContain(`${url} → ENOTFOUND`);
  });
});
