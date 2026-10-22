// SPDX-License-Identifier: Apache-2.0

/** Helpers for reading Issuer Service records whose shapes vary by API version. */

export type IhRecord = Record<string, any>;

/* --------------------------------- issuers -------------------------------- */

/** Best-effort extraction of an issuer participant-context DID. */
export function issuerId(rec: IhRecord): string {
  return String(rec['did'] ?? rec['participantId'] ?? rec['participantContextId'] ?? rec['id'] ?? '');
}

/** Id to use when deleting an issuer (context id preferred, DID fallback). */
export function issuerDeleteId(rec: IhRecord): string {
  return String(rec['participantContextId'] ?? rec['did'] ?? rec['participantId'] ?? '');
}

export function issuerRoles(p: IhRecord): string[] {
  const raw = p['roles'] ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((r) => String(r)).filter(Boolean);
}

export function issuerActive(p: IhRecord): boolean {
  return p['active'] !== false;
}

/* -------------------------------- holders --------------------------------- */

export function holderId(h: IhRecord): string {
  return String(h['holderId'] ?? h['id'] ?? '');
}
export function holderName(h: IhRecord): string {
  return String(h['name'] ?? h['holderName'] ?? '');
}
export function holderDid(h: IhRecord): string {
  return String(h['did'] ?? '');
}

/* --------------------------- issued credentials --------------------------- */

function innerCredential(item: IhRecord): IhRecord {
  return (item['credential'] ?? item) as IhRecord;
}

/** Credential type names, minus the generic "VerifiableCredential" marker. */
export function credentialTypes(item: IhRecord): string[] {
  const cred = innerCredential(item);
  const raw = cred['type'] ?? item['type'] ?? [];
  const types = Array.isArray(raw) ? raw : [raw];
  return types.map((t) => String(t)).filter((t) => t && t !== 'VerifiableCredential');
}

export function credentialFormat(item: IhRecord): string {
  return String(item['format'] ?? '—');
}

/** Holder (credential subject) id of an issued credential. */
export function credentialHolder(item: IhRecord): string {
  const raw = innerCredential(item)['credentialSubject'];
  if (!raw) return '';
  const subjects = Array.isArray(raw) ? raw : [raw];
  return subjects.length ? String(subjects[0]?.id ?? '') : '';
}

export function credentialIssued(item: IhRecord): string | null {
  const cred = innerCredential(item);
  const d = cred['issuanceDate'] ?? cred['validFrom'];
  return d ? String(d) : null;
}

export function credentialExpiry(item: IhRecord): string | null {
  const cred = innerCredential(item);
  const d = cred['expirationDate'] ?? cred['validUntil'];
  return d ? String(d) : null;
}

/** Revocation/suspension status purposes declared on the credential, if any. */
export function credentialStatusPurposes(item: IhRecord): string[] {
  const raw = innerCredential(item)['credentialStatus'];
  if (!raw) return [];
  const statuses = Array.isArray(raw) ? raw : [raw];
  return [...new Set(statuses.map((s) => String(s?.statusPurpose ?? 'unknown')))];
}

export function isExpired(iso: string | null): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return !Number.isNaN(t) && t < Date.now();
}

/** Format an ISO date to `YYYY-MM-DD HH:mm UTC`, or an em dash. */
export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return `${new Date(t).toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

/* -------------------------------- templates ------------------------------- */

export function issuerTemplate(issuerDomain: string): Record<string, unknown> {
  const domain = issuerDomain.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'example.com';
  const did = `did:web:${domain}:issuer:participant`;
  return {
    did,
    participantId: did,
    participantType: did,
    roles: [],
    active: true,
    authentication: [`${did}#key-1`],
    serviceEndpoints: [
      {
        id: 'issuer-service-1',
        type: 'IssuerService',
        serviceEndpoint: `https://${domain}/api/issuance/v1alpha/participants/`,
      },
    ],
    key: { keyId: `${did}#key-1`, privateKeyAlias: 'key-1', keyGeneratorParams: { algorithm: 'EdDSA' } },
  };
}

export function attestationTemplate(): Record<string, unknown> {
  return {
    id: 'my-attestation-def',
    attestationType: 'database',
    configuration: { tableName: 'attestations', dataSourceName: 'default', idColumn: 'holder_id' },
  };
}

export function credentialDefinitionTemplate(): Record<string, unknown> {
  return {
    id: 'my-credential-def',
    credentialType: 'MyCredential',
    attestations: [],
    jsonSchema: '{}',
    jsonSchemaUrl: '',
    mappings: [],
    rules: [],
    format: 'VC1_0_JWT',
    validity: 31536000,
  };
}

export function holderTemplate(): Record<string, unknown> {
  return {
    holderId: 'did:web:participant.example.com',
    did: 'did:web:participant.example.com',
    name: 'Participant Name',
  };
}

export function definitionTemplateFor(resourceType: string): Record<string, unknown> {
  if (resourceType === 'attestations') return attestationTemplate();
  if (resourceType === 'credentials') return credentialDefinitionTemplate();
  return holderTemplate();
}
