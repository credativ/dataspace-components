// SPDX-License-Identifier: Apache-2.0

import { loginSchema } from '@issuer-dashboard/shared';
import type { FastifyInstance } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { verifyCredentials } from '../services/userService.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/login', async (req, reply) => {
    const body = parseOr400(loginSchema, req.body, reply);
    if (!body) return;

    const user = await verifyCredentials(body.email, body.password);
    if (!user) {
      return reply.code(401).send({ status: 401, message: 'Invalid email or password' });
    }
    req.session.user = { id: user.id, name: user.name, email: user.email };
    return { status: 200, data: user };
  });

  app.post('/auth/logout', async (req, reply) => {
    await new Promise<void>((resolve, reject) => {
      req.session.destroy((err?: Error) => (err ? reject(err) : resolve()));
    });
    return reply.send({ status: 200, message: 'Logged out' });
  });

  app.get('/auth/me', async (req, reply) => {
    if (!req.session.user) {
      return reply.code(401).send({ status: 401, message: 'Not authenticated' });
    }
    return { status: 200, data: req.session.user };
  });
}
