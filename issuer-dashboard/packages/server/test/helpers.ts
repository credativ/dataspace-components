// SPDX-License-Identifier: Apache-2.0

import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyRequest } from 'fastify';
import type { SessionUser } from '../src/plugins/auth.js';

export const TEST_USER: SessionUser = { id: 'user-1', name: 'Test User', email: 'test@example.com' };

/** Send this header to make a request authenticated as TEST_USER. */
export const AUTH = { 'x-test-auth': '1' };

export interface FakeSession {
  user?: SessionUser;
  destroyed: boolean;
  destroy(cb: (err?: Error) => void): void;
}

/**
 * Fastify instance with a minimal in-memory stand-in for @fastify/session, so
 * the real requireAuth preHandler runs without a Postgres session store.
 * `sessions` collects every session object for assertions.
 */
export async function buildRouteApp(
  routes: FastifyPluginAsync,
): Promise<{ app: FastifyInstance; sessions: FakeSession[] }> {
  const sessions: FakeSession[] = [];
  const app = Fastify();
  // Placeholder only; the onRequest hook assigns a fresh FakeSession per request.
  app.decorateRequest('session', null as unknown as FastifyRequest['session']);
  app.addHook('onRequest', async (req) => {
    const session: FakeSession = {
      user: req.headers['x-test-auth'] ? TEST_USER : undefined,
      destroyed: false,
      destroy(cb) {
        this.destroyed = true;
        cb();
      },
    };
    sessions.push(session);
    (req as unknown as { session: FakeSession }).session = session;
  });
  await app.register(routes);
  await app.ready();
  return { app, sessions };
}
