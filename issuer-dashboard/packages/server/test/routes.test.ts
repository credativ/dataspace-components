// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerApiRoutes } from '../src/routes/index.js';
import * as definitions from '../src/services/definitionTemplateService.js';
import * as issuer from '../src/services/issuerService.js';
import * as settings from '../src/services/settingsService.js';
import * as users from '../src/services/userService.js';
import { AUTH, buildRouteApp, TEST_USER, type FakeSession } from './helpers.js';

vi.mock('../src/services/userService.js', () => ({
  verifyCredentials: vi.fn(),
  listUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
}));
vi.mock('../src/services/settingsService.js', () => ({
  getIssuerConfig: vi.fn(),
  getIssuerConfigDto: vi.fn(),
  saveIssuerConfig: vi.fn(),
}));
vi.mock('../src/services/definitionTemplateService.js', () => ({
  listTemplates: vi.fn(),
  saveTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
}));
// Replace every exported service function, keep the IssuerError class.
vi.mock('../src/services/issuerService.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/issuerService.js')>();
  return Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [name, value === actual.IssuerError ? value : vi.fn()]),
  );
});

const USER_ID = '7b0c6f3e-1d2a-4c5b-9e8f-0a1b2c3d4e5f';
const userDto = {
  id: USER_ID,
  name: 'Alice',
  email: 'alice@example.com',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

let app: FastifyInstance;
let sessions: FakeSession[];

beforeAll(async () => {
  ({ app, sessions } = await buildRouteApp(registerApiRoutes));
});
afterAll(() => app.close());
beforeEach(() => {
  vi.clearAllMocks();
  sessions.length = 0;
});

describe('authentication guard', () => {
  it.each([
    ['GET', '/users'],
    ['POST', '/users'],
    ['PUT', `/users/${USER_ID}`],
    ['DELETE', `/users/${USER_ID}`],
    ['GET', '/config'],
    ['PUT', '/config'],
    ['POST', '/config/verify'],
    ['GET', '/issuers'],
    ['POST', '/issuers'],
    ['DELETE', '/issuers/x'],
    ['GET', '/attestations'],
    ['GET', '/credential-definitions'],
    ['PUT', '/credential-definitions'],
    ['GET', '/issued-credentials'],
    ['GET', '/holders'],
    ['DELETE', '/holders/x'],
    ['GET', '/definitions/attestations'],
    ['PUT', '/definitions/attestations/a.json'],
    ['DELETE', '/definitions/attestations/a.json'],
  ] as const)('%s %s returns 401 without a session and calls no service', async (method, url) => {
    const res = await app.inject({ method, url, payload: method === 'GET' || method === 'DELETE' ? undefined : {} });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ status: 401, message: 'Not authenticated' });
    for (const mod of [users, settings, definitions, issuer]) {
      for (const fn of Object.values(mod)) {
        if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled();
      }
    }
  });
});

describe('auth routes', () => {
  it('rejects a malformed login body with 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'not-an-email' } });
    expect(res.statusCode).toBe(400);
    expect(users.verifyCredentials).not.toHaveBeenCalled();
  });

  it('rejects wrong credentials with 401 and leaves the session anonymous', async () => {
    vi.mocked(users.verifyCredentials).mockResolvedValue(null);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'alice@example.com', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
    expect(sessions[0]!.user).toBeUndefined();
  });

  it('stores the user in the session on successful login', async () => {
    vi.mocked(users.verifyCredentials).mockResolvedValue(userDto);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'alice@example.com', password: 'secret' },
    });
    expect(res.statusCode).toBe(200);
    expect(sessions[0]!.user).toEqual({ id: USER_ID, name: 'Alice', email: 'alice@example.com' });
  });

  it('destroys the session on logout', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/logout', headers: AUTH });
    expect(res.statusCode).toBe(200);
    expect(sessions[0]!.destroyed).toBe(true);
  });

  it('returns the session user from /auth/me and 401 without a session', async () => {
    expect((await app.inject({ url: '/auth/me', headers: AUTH })).json().data).toEqual(TEST_USER);
    expect((await app.inject({ url: '/auth/me' })).statusCode).toBe(401);
  });
});

describe('user routes', () => {
  const newUser = { name: 'Bob', email: 'bob@example.com', password: 'secret' };

  it('creates a user with 201', async () => {
    vi.mocked(users.createUser).mockResolvedValue(userDto);
    const res = await app.inject({ method: 'POST', url: '/users', headers: AUTH, payload: newUser });
    expect(res.statusCode).toBe(201);
    expect(users.createUser).toHaveBeenCalledWith(newUser);
  });

  it('returns 409 when the email already exists', async () => {
    vi.mocked(users.createUser).mockResolvedValue(null);
    const res = await app.inject({ method: 'POST', url: '/users', headers: AUTH, payload: newUser });
    expect(res.statusCode).toBe(409);
  });

  it('rejects an invalid user body with 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/users', headers: AUTH, payload: { name: '' } });
    expect(res.statusCode).toBe(400);
    expect(users.createUser).not.toHaveBeenCalled();
  });

  it('rejects updates for a non-UUID id with 400', async () => {
    const res = await app.inject({ method: 'PUT', url: '/users/not-a-uuid', headers: AUTH, payload: newUser });
    expect(res.statusCode).toBe(400);
    expect(users.updateUser).not.toHaveBeenCalled();
  });

  it('returns 404 when updating or deleting an unknown user', async () => {
    vi.mocked(users.updateUser).mockResolvedValue(null);
    vi.mocked(users.deleteUser).mockResolvedValue(false);
    const put = await app.inject({ method: 'PUT', url: `/users/${USER_ID}`, headers: AUTH, payload: newUser });
    const del = await app.inject({ method: 'DELETE', url: `/users/${USER_ID}`, headers: AUTH });
    expect(put.statusCode).toBe(404);
    expect(del.statusCode).toBe(404);
  });
});

describe('settings routes', () => {
  const current = {
    issuerKey: 'existing-key',
    issuerDomain: 'https://old.example',
    issuerAdminDomain: '',
    issuerDid: 'did:web:old.example',
  };
  const update = {
    issuerDomain: 'https://new.example',
    issuerAdminDomain: 'https://admin.new.example',
    issuerDid: 'did:web:new.example',
  };

  beforeEach(() => vi.mocked(settings.getIssuerConfig).mockResolvedValue(current));

  it('keeps the stored API key when the submitted key is empty', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/config',
      headers: AUTH,
      payload: { ...update, issuerKey: '' },
    });
    expect(res.statusCode).toBe(200);
    expect(settings.saveIssuerConfig).toHaveBeenCalledWith({ ...update, issuerKey: 'existing-key' });
  });

  it('keeps the stored API key when no key is submitted at all', async () => {
    await app.inject({ method: 'PUT', url: '/config', headers: AUTH, payload: update });
    expect(settings.saveIssuerConfig).toHaveBeenCalledWith({ ...update, issuerKey: 'existing-key' });
  });

  it('replaces the API key when a new one is submitted', async () => {
    await app.inject({ method: 'PUT', url: '/config', headers: AUTH, payload: { ...update, issuerKey: 'new-key' } });
    expect(settings.saveIssuerConfig).toHaveBeenCalledWith({ ...update, issuerKey: 'new-key' });
  });

  it('serves the key-less DTO on GET /config', async () => {
    const dto = { issuerDomain: 'https://old.example', issuerAdminDomain: '', issuerDid: 'did:web:old.example', issuerKeySet: true };
    vi.mocked(settings.getIssuerConfigDto).mockResolvedValue(dto);
    const res = await app.inject({ url: '/config', headers: AUTH });
    expect(res.json().data).toEqual(dto);
    expect(settings.getIssuerConfig).not.toHaveBeenCalled();
  });

  it('rejects a verify request without domain with 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/config/verify', headers: AUTH, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(issuer.verifyIssuerConnection).not.toHaveBeenCalled();
  });
});

describe('definition template routes', () => {
  it('returns 404 for an unknown resource type', async () => {
    const res = await app.inject({ url: '/definitions/unknown', headers: AUTH });
    expect(res.statusCode).toBe(404);
    expect(definitions.listTemplates).not.toHaveBeenCalled();
  });

  it('rejects names without .json suffix with 400', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/definitions/attestations/template.txt',
      headers: AUTH,
      payload: { id: 'x' },
    });
    expect(res.statusCode).toBe(400);
    expect(definitions.saveTemplate).not.toHaveBeenCalled();
  });

  it('decodes the name and saves the request body as content', async () => {
    vi.mocked(definitions.saveTemplate).mockImplementation(async (input) => ({
      id: 't1',
      ...input,
      createdAt: '',
      updatedAt: '',
    }));
    const res = await app.inject({
      method: 'PUT',
      url: '/definitions/attestations/my%20template.json',
      headers: AUTH,
      payload: { id: 'x' },
    });
    expect(res.statusCode).toBe(200);
    expect(definitions.saveTemplate).toHaveBeenCalledWith({
      resourceType: 'attestations',
      name: 'my template.json',
      content: { id: 'x' },
    });
  });

  it('returns 404 when deleting an unknown template', async () => {
    vi.mocked(definitions.deleteTemplate).mockResolvedValue(false);
    const res = await app.inject({ method: 'DELETE', url: '/definitions/attestations/a.json', headers: AUTH });
    expect(res.statusCode).toBe(404);
  });
});

describe('issuer proxy routes', () => {
  it('URL-decodes ids before passing them to the service', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/holders/did%3Aweb%3Aholder', headers: AUTH });
    expect(res.statusCode).toBe(200);
    expect(issuer.deleteHolder).toHaveBeenCalledWith('did:web:holder');
  });

  it('wraps service results in a status envelope', async () => {
    vi.mocked(issuer.listIssuers).mockResolvedValue([{ id: 'a' }]);
    const res = await app.inject({ url: '/issuers', headers: AUTH });
    expect(res.json()).toEqual({ status: 200, data: [{ id: 'a' }] });
  });
});
