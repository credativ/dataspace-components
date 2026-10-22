// SPDX-License-Identifier: Apache-2.0

import { createUserSchema, updateUserSchema } from '@issuer-dashboard/shared';
import type { FastifyInstance } from 'fastify';
import { parseOr400 } from '../lib/validate.js';
import { requireAuth } from '../plugins/auth.js';
import { createUser, deleteUser, listUsers, updateUser } from '../services/userService.js';

export async function userRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/users', async () => ({ status: 200, data: await listUsers() }));

  app.post('/users', async (req, reply) => {
    const body = parseOr400(createUserSchema, req.body, reply);
    if (!body) return;
    const user = await createUser(body);
    if (!user) return reply.code(409).send({ status: 409, message: 'Email already exists' });
    return reply.code(201).send({ status: 201, data: user });
  });

  app.put('/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = parseOr400(updateUserSchema, { ...(req.body as object), user_id: id }, reply);
    if (!body) return;
    const user = await updateUser(body);
    if (!user) return reply.code(404).send({ status: 404, message: 'User not found' });
    return { status: 200, data: user };
  });

  app.delete('/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = await deleteUser(id);
    if (!ok) return reply.code(404).send({ status: 404, message: 'User not found' });
    return { status: 200, message: 'User deleted successfully' };
  });
}
