// SPDX-License-Identifier: Apache-2.0

import type { FastifyReply } from 'fastify';
import { ZodError, type ZodTypeAny, type z } from 'zod';

/**
 * Parse `data` with `schema`. On failure sends a 400 with the flattened issues
 * and returns undefined so the handler can `return`.
 */
export function parseOr400<S extends ZodTypeAny>(
  schema: S,
  data: unknown,
  reply: FastifyReply,
): z.infer<S> | undefined {
  const result = schema.safeParse(data);
  if (!result.success) {
    const err = result.error as ZodError;
    void reply.code(400).send({ status: 400, message: 'Validation failed', errors: err.flatten() });
    return undefined;
  }
  return result.data;
}
