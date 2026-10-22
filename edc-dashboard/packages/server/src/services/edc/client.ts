// SPDX-License-Identifier: Apache-2.0

import type { RequestTrace } from '@edc-dashboard/shared';
import { type AxiosError, type AxiosResponse } from 'axios';
import { env } from '../../env.js';
import { logger } from '../../lib/logger.js';

/** EDC JSON-LD default vocabulary namespace. */
export const EDC_VOCAB = 'https://w3id.org/edc/v0.0.1/ns/';

/** Management-API auth + content-type headers. */
export function headers(): Record<string, string> {
  return { 'x-api-key': env.apiKey, 'Content-Type': 'application/json' };
}

/** A management-API QuerySpec envelope (used by the `/request` list endpoints). */
export function querySpec(limit = 1000) {
  return { '@context': { '@vocab': EDC_VOCAB }, '@type': 'QuerySpec', offset: 0, limit };
}

/** HTTP status of a failed axios call, defaulting to 500 for network errors. */
export function errStatus(e: unknown): number {
  return (e as AxiosError).response?.status ?? 500;
}

/** First `message` from an EDC error array, falling back to the JS error message. */
export function firstEdcMessage(e: unknown): string | undefined {
  const data = (e as AxiosError).response?.data as unknown;
  if (Array.isArray(data) && data[0] && typeof data[0] === 'object' && 'message' in data[0]) {
    return String((data[0] as { message: unknown }).message);
  }
  return (e as Error).message;
}

export const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Turn any failure into an operator-facing debugging line: URL, HTTP status/body, or network code. */
export function describeAxiosError(e: unknown, url: string): string {
  const ax = e as AxiosError;
  if (ax.response) {
    const raw = ax.response.data;
    const body = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : '';
    const snippet = body ? ` Response: ${body.slice(0, 300)}` : '';
    return `${url} → HTTP ${ax.response.status} ${ax.response.statusText ?? ''}.${snippet}`.trim();
  }
  if (ax.code) {
    return `${url} → ${ax.code}: ${ax.message}. Check the URL/host, DNS resolution, TLS/CA trust and that the service is reachable from the dashboard pod.`;
  }
  return `${url} → ${(e as Error).message}`;
}

/** Outcome of a single upstream call: the built RequestTrace plus the parsed status/data/message. */
export interface TracedCall {
  ok: boolean;
  status: number;
  /** Response body on success; undefined on failure. */
  data: unknown;
  /** Human-readable failure reason (undefined on success). */
  message?: string;
  trace: RequestTrace;
}

/**
 * Perform one upstream EDC HTTP call, building the {@link RequestTrace} once for
 * both the success and error paths and logging any failure with context. This
 * replaces the hand-rolled try/catch + trace blocks that were duplicated across
 * the EDC services (and silently swallowed the upstream cause).
 */
export async function traced(
  method: string,
  url: string,
  requestBody: unknown,
  send: () => Promise<AxiosResponse>,
): Promise<TracedCall> {
  try {
    const res = await send();
    return {
      ok: true,
      status: 200,
      data: res.data,
      trace: { method, url, requestBody, responseStatus: res.status, responseData: res.data },
    };
  } catch (e) {
    const ax = e as AxiosError;
    const status = ax.response?.status ?? 500;
    const message = firstEdcMessage(e);
    logger.error(
      { method, url, status, response: ax.response?.data },
      `EDC request failed: ${method} ${url} → ${message ?? 'unknown error'}`,
    );
    return {
      ok: false,
      status,
      data: undefined,
      message,
      trace: { method, url, requestBody, responseStatus: ax.response?.status, responseData: ax.response?.data },
    };
  }
}
