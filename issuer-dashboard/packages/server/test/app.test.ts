// SPDX-License-Identifier: Apache-2.0

import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { IssuerError } from '../src/services/issuerService.js';

vi.mock('../src/env.js', () => ({ env: { basePath: '/issuer', nodeEnv: 'production' } }));
// Skip the Postgres-backed session store; the routes below do not need sessions.
vi.mock('../src/plugins/auth.js', () => ({ registerAuth: async () => {} }));
vi.mock('../src/routes/index.js', () => ({
  registerApiRoutes: async (app: FastifyInstance) => {
    app.get('/ok', async () => ({ status: 200 }));
    app.get('/issuer-error', async () => {
      throw new IssuerError(503, { reason: 'upstream down' });
    });
    app.get('/client-error', async () => {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    });
    app.get('/crash', async () => {
      throw new Error('db password=hunter2 leaked in message');
    });
  },
}));

const INDEX_HTML = `<!doctype html>
<html><head>
<script>window.__BASE_PATH__ = '__RUNTIME_BASE_PATH__';</script>
<script type="module" src="/__BASE_PATH__/assets/app.js"></script>
</head><body></body></html>`;

let webRoot: string;

function makeWebRoot(withSpa: boolean): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'issuer-web-'));
  if (withSpa) {
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'index.html'), INDEX_HTML);
    fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log("app");');
  }
  return dir;
}

async function appWith(root: string): Promise<FastifyInstance> {
  process.env.WEB_ROOT = root;
  const app = await buildApp();
  await app.ready();
  return app;
}

afterEach(() => {
  delete process.env.WEB_ROOT;
});

describe('error handler', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    webRoot = makeWebRoot(false);
    app = await appWith(webRoot);
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(webRoot, { recursive: true, force: true });
  });

  it('shapes IssuerError as { status, detail } with its status code', async () => {
    const res = await app.inject('/issuer/api/issuer-error');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 503, detail: { reason: 'upstream down' } });
  });

  it('passes client errors through with their message', async () => {
    const res = await app.inject('/issuer/api/client-error');
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ status: 413, message: 'Payload too large' });
  });

  it('answers unexpected errors with a generic 500 that does not leak details', async () => {
    const res = await app.inject('/issuer/api/crash');
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ status: 500, message: 'Internal Server Error' });
  });

  it('mounts the API and the health check under BASE_PATH', async () => {
    expect((await app.inject('/issuer/api/ok')).statusCode).toBe(200);
    expect((await app.inject('/issuer/healthz')).json()).toEqual({ status: 'ok' });
    expect((await app.inject('/api/ok')).statusCode).toBe(404);
  });
});

describe('SPA serving', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    webRoot = makeWebRoot(true);
    app = await appWith(webRoot);
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(webRoot, { recursive: true, force: true });
  });

  it('rewrites the base path placeholders in index.html', async () => {
    const res = await app.inject('/issuer');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('src="/issuer/assets/app.js"');
    expect(res.body).toContain("window.__BASE_PATH__ = '/issuer'");
    expect(res.body).not.toContain('__RUNTIME_BASE_PATH__');
  });

  it('serves static assets under BASE_PATH', async () => {
    const res = await app.inject('/issuer/assets/app.js');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('console.log("app");');
  });

  it('falls back to index.html for client-side routes', async () => {
    const res = await app.inject('/issuer/holders/details');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('/issuer/assets/app.js');
  });

  it('answers unknown API paths with a JSON 404 instead of the SPA', async () => {
    const res = await app.inject('/issuer/api/does-not-exist');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ status: 404, message: 'Not found' });
  });

  it('does not fall back to the SPA for non-GET requests', async () => {
    const res = await app.inject({ method: 'POST', url: '/issuer/holders' });
    expect(res.statusCode).toBe(404);
  });
});
