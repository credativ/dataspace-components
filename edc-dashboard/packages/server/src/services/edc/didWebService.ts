// SPDX-License-Identifier: Apache-2.0

import axios, { type AxiosError } from 'axios';

/** Resolve a did:web DID document by fetching its well-known / path-based did.json. */
export async function resolveDidWeb(did: string): Promise<{ status: number; data: unknown }> {
  const trimmed = did.trim();
  if (!trimmed.startsWith('did:web:')) {
    return { status: 400, data: { error: 'Only did:web DIDs are supported' } };
  }
  try {
    const withoutPrefix = trimmed.slice('did:web:'.length);
    const segments = withoutPrefix.split(':');
    const host = segments[0];
    const path = segments.length > 1 ? `${segments.slice(1).join('/')}/did.json` : '.well-known/did.json';
    const res = await axios.get(`https://${host}/${path}`, { timeout: 10000 });
    return { status: 200, data: res.data };
  } catch (e) {
    const ax = e as AxiosError;
    return { status: ax.response?.status ?? 502, data: { error: (e as Error).message } };
  }
}
