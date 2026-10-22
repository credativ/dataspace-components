// SPDX-License-Identifier: Apache-2.0

/** Helpers for reading IdentityHub records whose shapes vary by API version. */

export type IhRecord = Record<string, unknown>;

/** Best-effort extraction of a participant's DID/context id from an IdentityHub record. */
export function extractParticipantId(rec: IhRecord): string {
  return String(rec['participantContextId'] ?? rec['did'] ?? rec['participantId'] ?? rec['id'] ?? '');
}

/** Roles assigned to a participant context. */
export function participantRoles(p: IhRecord): string[] {
  const raw = p['roles'] ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((r) => String(r)).filter(Boolean);
}

/** Whether a participant context is active (defaults to true when unspecified). */
export function participantActive(p: IhRecord): boolean {
  return p['active'] !== false;
}

/** Service entries of a DID document. */
export interface DidService {
  id: string;
  type: string;
  serviceEndpoint: string;
}

export function didServices(doc: IhRecord): DidService[] {
  const raw = doc['service'] ?? [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return arr
    .filter((s): s is IhRecord => !!s && typeof s === 'object')
    .map((s) => ({
      id: String(s['id'] ?? ''),
      type: String(s['type'] ?? ''),
      serviceEndpoint: String(s['serviceEndpoint'] ?? ''),
    }));
}

/** Unwrap a credential item to its inner credential object (handles the VC envelope). */
function innerCredential(item: IhRecord): IhRecord {
  const vc = (item['verifiableCredential'] ?? item) as IhRecord;
  return (vc['credential'] ?? vc) as IhRecord;
}

/** Credential type names, minus the generic "VerifiableCredential" marker. */
export function credentialTypes(item: IhRecord): string[] {
  const cred = innerCredential(item);
  const raw = cred['type'] ?? item['type'] ?? [];
  const types = Array.isArray(raw) ? raw : [raw];
  return types.map((t) => String(t)).filter((t) => t && t !== 'VerifiableCredential');
}

/** Serialization format (e.g. VC1_0_JWT), or a generic "VC" when only an envelope is present. */
export function credentialFormat(item: IhRecord): string {
  return String(item['format'] ?? (item['verifiableCredential'] ? 'VC' : '—'));
}

// IdentityHub stores the credential lifecycle as an integer VcStatus enum; map
// the well-known codes to readable labels (unknown codes fall through as-is).
const VC_STATUS: Record<string, string> = {
  '100': 'INITIAL',
  '200': 'REQUESTING',
  '300': 'REQUESTED',
  '400': 'ISSUING',
  '500': 'ISSUED',
  '600': 'REISSUE_REQUESTING',
  '700': 'REISSUE_REQUESTED',
  '800': 'TERMINATED',
  '900': 'ERROR',
  '1000': 'EXPIRED',
  '1100': 'NOT_YET_VALID',
};

/** Lifecycle state of the credential (ISSUED / REQUESTED / TERMINATED / …). */
export function credentialStatus(item: IhRecord): string {
  const raw = item['state'] ?? item['status'];
  if (raw === undefined || raw === null || raw === '') return '—';
  const key = String(raw);
  return VC_STATUS[key] ?? key;
}

/** Mantine badge color for a credential status. */
export function credentialStatusColor(item: IhRecord): string {
  const s = credentialStatus(item).toLowerCase();
  if (s === 'issued' || s === 'active') return 'green';
  if (s === 'terminated' || s === 'error' || s === 'expired' || s === 'revoked') return 'red';
  if (s === 'suspended' || s === 'reissue_requesting' || s === 'reissue_requested' || s === 'not_yet_valid') return 'yellow';
  return 'gray';
}

/** Issuance date (issuanceDate or validFrom), or null. */
export function credentialIssued(item: IhRecord): string | null {
  const cred = innerCredential(item);
  const d = cred['issuanceDate'] ?? cred['validFrom'];
  return d ? String(d) : null;
}

/** Expiration date (expirationDate or validUntil), or null when the credential never expires. */
export function credentialExpiry(item: IhRecord): string | null {
  const cred = innerCredential(item);
  const d = cred['expirationDate'] ?? cred['validUntil'];
  return d ? String(d) : null;
}

export interface Validity {
  /** Human phrase: "expired", "expires today", "3 days left", "5 months left", … */
  label: string;
  /** 'expired' | 'soon' (< 30 days) | 'ok' | 'none' (no expiry set). */
  level: 'expired' | 'soon' | 'ok' | 'none';
}

/** Remaining validity of a credential relative to now. */
export function credentialValidity(item: IhRecord): Validity {
  const iso = credentialExpiry(item);
  if (!iso) return { label: 'no expiry', level: 'none' };
  const end = Date.parse(iso);
  if (Number.isNaN(end)) return { label: iso, level: 'none' };
  const ms = end - Date.now();
  if (ms <= 0) return { label: 'expired', level: 'expired' };
  const days = Math.floor(ms / 86_400_000);
  const level: Validity['level'] = days < 30 ? 'soon' : 'ok';
  if (days === 0) return { label: 'expires today', level: 'soon' };
  if (days < 60) return { label: `${days} day${days === 1 ? '' : 's'} left`, level };
  const months = Math.floor(days / 30);
  if (months < 24) return { label: `${months} months left`, level };
  return { label: `${Math.floor(days / 365)} years left`, level };
}

/** Mantine badge color for a validity level. */
export function validityColor(level: Validity['level']): string {
  if (level === 'expired') return 'red';
  if (level === 'soon') return 'yellow';
  if (level === 'ok') return 'green';
  return 'gray';
}

/** Format an ISO date to `YYYY-MM-DD HH:mm UTC`, or an em dash. */
export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return `${new Date(t).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}
