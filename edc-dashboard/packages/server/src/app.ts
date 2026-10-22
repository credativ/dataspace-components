// SPDX-License-Identifier: Apache-2.0

import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { setUpstreamLogger } from './lib/logger.js';
import { registerAuth } from './plugins/auth.js';
import { registerApiRoutes } from './routes/index.js';
import { IdentityHubError } from './services/identityHubService.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

/** Root of the built SPA (index.html + assets/). Overridable via WEB_ROOT. */
function webRoot(): string {
  return process.env.WEB_ROOT ?? path.resolve(dirname, '../web');
}

/**
 * The SPA is built with Vite base "/__BASE_PATH__/". At serve time we rewrite
 * that token to the runtime BASE_PATH so asset URLs and the router basename are
 * correct under any reverse-proxy sub-path, without a rebuild.
 */
function renderIndexHtml(root: string): string {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // Baked Vite asset URLs (/__BASE_PATH__/assets/...) and the runtime config token.
  return html.split('/__BASE_PATH__').join(env.basePath).split('__RUNTIME_BASE_PATH__').join(env.basePath);
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = fastify({
    logger:
      env.nodeEnv === 'production'
        ? true
        : { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } },
    trustProxy: true,
  });

  // Let the (request-agnostic) service layer log upstream failures through the
  // same pino instance instead of silently swallowing them.
  setUpstreamLogger(app.log);

  await app.register(fastifyHelmet, {
    // The SPA is same-origin; a strict CSP would need per-asset nonces. Disable
    // the default CSP here and rely on same-origin + the other helmet headers.
    contentSecurityPolicy: false,
  });

  await registerAuth(app);

  // Central error handler: shape typed upstream errors and client (4xx) errors,
  // and make sure any unexpected throw is logged instead of vanishing into a
  // bare 500. Cascades into the encapsulated API-route scope below.
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof IdentityHubError) {
      return reply.code(error.status).send({ status: error.status, detail: error.detail });
    }
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({ status: statusCode, message: (error as Error).message });
    }
    request.log.error({ err: error, url: request.url }, 'Unhandled error in request');
    return reply.code(500).send({ status: 500, message: 'Internal Server Error' });
  });

  const apiPrefix = `${env.basePath}/api`;
  await app.register(async (scope) => registerApiRoutes(scope), { prefix: apiPrefix });

  app.get(`${env.basePath}/healthz`, async () => ({ status: 'ok' }));

  const root = webRoot();
  const hasSpa = fs.existsSync(path.join(root, 'index.html'));

  if (hasSpa) {
    const indexHtml = renderIndexHtml(root);
    const sendIndex = (reply: import('fastify').FastifyReply) =>
      reply.code(200).type('text/html').send(indexHtml);

    await app.register(fastifyStatic, {
      root,
      prefix: `${env.basePath}/`,
      index: false,
      wildcard: false,
    });

    // SPA entry + client-side-routed deep links fall back to index.html.
    app.get(env.basePath || '/', async (_req, reply) => sendIndex(reply));

    app.setNotFoundHandler(async (req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith(apiPrefix)) {
        return sendIndex(reply);
      }
      return reply.code(404).send({ status: 404, message: 'Not found' });
    });
  } else {
    app.log.warn(`No SPA build found at ${root} — serving API only (dev mode uses the Vite dev server).`);
  }

  return app;
}
