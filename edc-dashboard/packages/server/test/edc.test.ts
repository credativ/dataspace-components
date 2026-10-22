// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { deriveAssetId } from '../src/services/edc/assetService.js';

describe('deriveAssetId', () => {
  it('uses the BaSyx base64 id verbatim when present', () => {
    expect(deriveAssetId('YmFzZTY0LWlk', 'https://data', 'name')).toBe('YmFzZTY0LWlk');
  });

  it('derives a deterministic UUIDv5 from the base URL when no base64 id', () => {
    const a = deriveAssetId('', 'https://data/endpoint', 'name');
    const b = deriveAssetId('', 'https://data/endpoint', 'different-name');
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).toBe(b); // same base URL → same id, regardless of name
  });

  it('falls back to the name when no base URL', () => {
    const a = deriveAssetId('', '', 'my-asset');
    const b = deriveAssetId('', '', 'my-asset');
    expect(a).toBe(b);
    expect(a).not.toBe(deriveAssetId('', '', 'other-asset'));
  });
});
