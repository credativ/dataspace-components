// SPDX-License-Identifier: Apache-2.0

/** Helpers for reading EDC JSON-LD records whose keys may be namespaced. */

export type EdcRecord = Record<string, unknown>;

export function edcId(rec: EdcRecord): string {
  return String(rec['@id'] ?? rec['edc:id'] ?? '');
}

export function edcProps(rec: EdcRecord): EdcRecord {
  return (rec['properties'] ?? rec['edc:properties'] ?? {}) as EdcRecord;
}

export function edcName(rec: EdcRecord): string {
  const props = edcProps(rec);
  return String(props['name'] ?? props['edc:name'] ?? props['id'] ?? edcId(rec));
}

/** An asset's declared type, tolerating the BaSyx "AAS Type" property name. */
export function assetType(rec: EdcRecord): string {
  const props = edcProps(rec);
  return String(props['asset_type'] ?? props['AAS Type'] ?? '');
}

/**
 * The EDC management API returns either a bare array or a single object for
 * one-element results; normalize to an array.
 */
export function toArray(data: unknown): EdcRecord[] {
  if (Array.isArray(data)) return data as EdcRecord[];
  if (data && typeof data === 'object') return [data as EdcRecord];
  return [];
}
