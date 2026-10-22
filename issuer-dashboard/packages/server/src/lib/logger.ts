// SPDX-License-Identifier: Apache-2.0

/**
 * Service-layer logger. The Fastify/pino instance is not reachable from the
 * (request-agnostic) service modules, so `setUpstreamLogger` wires it in once at
 * startup and the services log through this thin, pino-compatible surface.
 * Until then (and in unit tests) it falls back to the console.
 */
export interface UpstreamLogger {
  error(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  info(obj: object, msg?: string): void;
}

const fallback: UpstreamLogger = {
  error: (obj, msg) => console.error(msg ?? '', obj),
  warn: (obj, msg) => console.warn(msg ?? '', obj),
  info: (obj, msg) => console.info(msg ?? '', obj),
};

let current: UpstreamLogger = fallback;

/** Point the service-layer logger at the Fastify/pino instance (called from buildApp). */
export function setUpstreamLogger(instance: UpstreamLogger): void {
  current = instance;
}

export const logger: UpstreamLogger = {
  error: (obj, msg) => current.error(obj, msg),
  warn: (obj, msg) => current.warn(obj, msg),
  info: (obj, msg) => current.info(obj, msg),
};
