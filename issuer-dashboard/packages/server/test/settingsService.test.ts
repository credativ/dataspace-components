// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getIssuerConfig, getIssuerConfigDto } from '../src/services/settingsService.js';

const { limit } = vi.hoisted(() => ({ limit: vi.fn() }));

// getRow() runs db.select().from().where().limit(); only the result matters here.
vi.mock('../src/db/client.js', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit }) }) }) },
}));
vi.mock('../src/env.js', () => ({
  env: {
    issuerKey: 'env-key',
    issuerDomain: 'https://env.example',
    issuerAdminDomain: '',
    issuerDid: 'did:web:env.example',
  },
}));

const storedRow = {
  id: 'singleton',
  issuerKey: 'db-key',
  issuerDomain: 'https://db.example',
  issuerAdminDomain: 'https://admin.db.example',
  issuerDid: 'did:web:db.example',
  updatedAt: new Date(),
};

beforeEach(() => limit.mockReset());

describe('getIssuerConfig', () => {
  it('prefers stored values over the environment', async () => {
    limit.mockResolvedValue([storedRow]);
    expect(await getIssuerConfig()).toEqual({
      issuerKey: 'db-key',
      issuerDomain: 'https://db.example',
      issuerAdminDomain: 'https://admin.db.example',
      issuerDid: 'did:web:db.example',
    });
  });

  it('falls back to the environment per field when stored values are empty', async () => {
    limit.mockResolvedValue([{ ...storedRow, issuerKey: '', issuerDomain: '' }]);
    expect(await getIssuerConfig()).toMatchObject({
      issuerKey: 'env-key',
      issuerDomain: 'https://env.example',
      issuerDid: 'did:web:db.example',
    });
  });

  it('uses the environment when nothing is stored', async () => {
    limit.mockResolvedValue([]);
    expect(await getIssuerConfig()).toEqual({
      issuerKey: 'env-key',
      issuerDomain: 'https://env.example',
      issuerAdminDomain: '',
      issuerDid: 'did:web:env.example',
    });
  });
});

describe('getIssuerConfigDto', () => {
  it('never exposes the API key, only whether one is set', async () => {
    limit.mockResolvedValue([storedRow]);
    const dto = await getIssuerConfigDto();
    expect(dto).not.toHaveProperty('issuerKey');
    expect(JSON.stringify(dto)).not.toContain('db-key');
    expect(dto).toEqual({
      issuerDomain: 'https://db.example',
      issuerAdminDomain: 'https://admin.db.example',
      issuerDid: 'did:web:db.example',
      issuerKeySet: true,
    });
  });
});
