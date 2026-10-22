// SPDX-License-Identifier: Apache-2.0

import fastifyCookie from '@fastify/cookie';
import fastifySession from '@fastify/session';
import connectPgSimple from 'connect-pg-simple';
import crypto from 'node:crypto';
import expressSession from 'express-session';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool } from '../db/client.js';
import { env } from '../env.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

// Augment the session object with our user field.
declare module 'fastify' {
  interface Session {
    user?: SessionUser;
  }
}

export async function registerAuth(app: FastifyInstance): Promise<void> {
  const secret = env.sessionSecret || crypto.randomBytes(32).toString('hex');
  if (!env.sessionSecret) {
    app.log.warn('SESSION_SECRET not set — generated a random secret; sessions reset on restart.');
  }

  // connect-pg-simple builds on express-session's Store base class; the resulting
  // store implements the get/set/destroy interface @fastify/session expects.
  const PgStore = connectPgSimple(expressSession);
  const store = new PgStore({ pool, createTableIfMissing: true, tableName: 'session' });

  const cookiePath = env.basePath || '/';
  const cookieName = `edc.sid${env.basePath.replace(/[^a-zA-Z0-9]/g, '_')}`;

  await app.register(fastifyCookie);
  await app.register(fastifySession, {
    secret,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    store: store as any,
    cookieName,
    saveUninitialized: false,
    cookie: {
      path: cookiePath,
      httpOnly: true,
      sameSite: 'lax',
      // 'auto': set the Secure attribute only when the (proxied) connection is
      // actually https. Works behind a TLS ingress (X-Forwarded-Proto: https,
      // trustProxy is on) as well as plain-http access (port-forward), where a
      // Secure cookie would otherwise never be sent back.
      secure: 'auto',
      maxAge: 1000 * 60 * 60 * 8, // 8h
    },
  });
}

/** preHandler that rejects unauthenticated API requests with 401. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!req.session.user) {
    // Send the 401 and stop the lifecycle explicitly rather than relying on the
    // caller noticing the reply was already sent.
    await reply.code(401).send({ status: 401, message: 'Not authenticated' });
    return;
  }
}
