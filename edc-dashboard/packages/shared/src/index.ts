// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Generic API envelope                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Trace of a single upstream HTTP call, surfaced to the UI so operators can see
 * exactly which EDC/IdentityHub request was made and how it responded.
 * Mirrors the `request`/`requests` objects the legacy dashboard returned.
 */
export interface RequestTrace {
  method: string;
  url: string;
  requestBody: unknown;
  responseStatus: number | undefined;
  responseData: unknown;
}

export interface ApiResult<T = unknown> {
  status: number;
  message?: string;
  data?: T;
  requests?: RequestTrace[];
}

/* -------------------------------------------------------------------------- */
/* Auth / users                                                               */
/* -------------------------------------------------------------------------- */

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createUserSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(2),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  user_id: z.string().uuid(),
  name: z.string().min(1).max(100),
  email: z.string().email(),
  // Empty string means "leave password unchanged".
  password: z.string().optional().default(''),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export interface UserDto {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Settings (BaSyx + IdentityHub/participant config)                          */
/* -------------------------------------------------------------------------- */

export const settingsSchema = z.object({
  basyxServerUrl: z.string().default(''),
  basyxAuthUrl: z.string().default(''),
  basyxClientId: z.string().default(''),
  basyxClientSecretKeyName: z.string().default(''),
  // IdentityHub / participant config (replaces the participant-seeder env file)
  participantDomain: z.string().default(''),
  participantEdcDomain: z.string().default(''),
  participantDid: z.string().default(''),
  issuerDid: z.string().default(''),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

/** Settings as returned to the client — the participant API key is never echoed. */
export interface SettingsDto extends SettingsInput {
  participantKeySet: boolean;
}

/* -------------------------------------------------------------------------- */
/* Assets                                                                     */
/* -------------------------------------------------------------------------- */

export const createAssetSchema = z.object({
  asset_name: z.string().min(1),
  base_url: z.string().min(1),
  asset_type: z.string().min(1),
  // OAuth2 is only needed for a secured data source; optional for unsecured ones.
  authorizationEndpoint: z.string().optional().default(''),
  grant_type: z.string().optional().default('client_credentials'),
  clientId: z.string().optional().default(''),
  clientSecretKey: z.string().optional().default(''),
  // Provided by the BaSyx picker for AAS/Submodel; empty for "Others" (the @id
  // is then derived deterministically from base_url).
  idshort: z.string().optional().default(''),
  base64id: z.string().optional().default(''),
  description: z.string().optional().default(''),
  // Advanced overrides (empty = use the default / derived value).
  assetId: z.string().optional().default(''),
  contenttype: z.string().optional().default('application/json'),
  dataAddressName: z.string().optional().default('Repo Url'),
  proxyPath: z.string().optional().default('false'),
  proxyQueryParams: z.string().optional().default('true'),
  proxyMethod: z.string().optional().default('false'),
});
export type CreateAssetInput = z.infer<typeof createAssetSchema>;

/** Raw EDC asset JSON-LD document, edited and submitted verbatim. Must carry an @id. */
export const rawAssetSchema = z.record(z.unknown()).refine(
  (b) => typeof b['@id'] === 'string' && (b['@id'] as string).length > 0,
  { message: 'Asset body must contain a non-empty "@id"' },
);

/** Probe a BaSyx server's reachability (and OAuth2, when configured). */
export const verifyBasyxSchema = z.object({
  basyxServerUrl: z.string().min(1),
  basyxAuthUrl: z.string().optional().default(''),
  basyxClientId: z.string().optional().default(''),
});
export type VerifyBasyxInput = z.infer<typeof verifyBasyxSchema>;

export interface BasyxVerifyStepDto {
  name: string;
  ok: boolean;
  detail: string;
}
export interface BasyxVerifyResultDto {
  ok: boolean;
  steps: BasyxVerifyStepDto[];
}

/** Generic connection-check result, shared by the BaSyx and IdentityHub verifiers. */
export type ConnectionCheckStepDto = BasyxVerifyStepDto;
export type ConnectionCheckResultDto = BasyxVerifyResultDto;

/** Probe the participant IdentityHub's reachability + API key. */
export const verifyIdentityHubSchema = z.object({
  participantDomain: z.string().min(1),
  // Empty means "use the stored key" (mirrors the write-only key UX).
  participantKey: z.string().optional().default(''),
});
export type VerifyIdentityHubInput = z.infer<typeof verifyIdentityHubSchema>;

export const basyxFetchSchema = z.object({
  basyxUrl: z.string().min(1),
  // Optional: only needed for a secured BaSyx (OAuth2 client-credentials).
  authorizationEndpoint: z.string().optional().default(''),
  clientId: z.string().optional().default(''),
  asset_type: z.enum(['AAS', 'Submodel']).or(z.string()),
});
export type BasyxFetchInput = z.infer<typeof basyxFetchSchema>;

/* -------------------------------------------------------------------------- */
/* Policies & contracts                                                       */
/* -------------------------------------------------------------------------- */

export const newPolicySchema = z.object({
  // Raw ODRL policy-definition JSON, as typed by the operator.
  data: z.string().min(1),
});
export type NewPolicyInput = z.infer<typeof newPolicySchema>;

/** A filesystem-provided policy-definition template with ${...} placeholders. */
export interface PolicyTemplateDto {
  name: string;
  content: string;
  placeholders: string[];
}

export const renderPolicyTemplateSchema = z.object({
  name: z.string().min(1),
  values: z.record(z.string()).default({}),
});
export type RenderPolicyTemplateInput = z.infer<typeof renderPolicyTemplateSchema>;

export const newContractSchema = z.object({
  policyId: z.string().min(1),
  contractId: z.string().min(1),
  asset: z.union([z.string(), z.array(z.string())]),
});
export type NewContractInput = z.infer<typeof newContractSchema>;

export const idBodySchema = z.object({ id: z.string().min(1) });

/* -------------------------------------------------------------------------- */
/* Catalog / negotiation / transfer                                           */
/* -------------------------------------------------------------------------- */

export const fetchCatalogSchema = z.object({
  address: z.string().min(1),
  counterPartyId: z.string().optional(),
});
export type FetchCatalogInput = z.infer<typeof fetchCatalogSchema>;

export const negotiateSchema = z.object({
  endpoint: z.string().min(1),
  assigner: z.string().min(1),
  asset: z.string().min(1),
  policyId: z.string().optional(),
  fullPolicy: z.string().optional(),
  description: z.string().optional().default(''),
});
export type NegotiateInput = z.infer<typeof negotiateSchema>;

export const startTransferSchema = z.object({
  connector: z.string().min(1),
  counter_party: z.string().min(1),
  contract_id: z.string().min(1),
  asset_id: z.string().min(1),
});
export type StartTransferInput = z.infer<typeof startTransferSchema>;

/** Pull data from an EDR data address via the server (avoids browser CORS/DNS/TLS issues). */
export const pullTransferDataSchema = z.object({
  endpoint: z.string().min(1),
  authorization: z.string().min(1),
});
export type PullTransferDataInput = z.infer<typeof pullTransferDataSchema>;

/** State-machine actions applicable to a transfer process via the EDC management API. */
export const TRANSFER_ACTIONS = ['terminate', 'suspend', 'resume', 'deprovision'] as const;
export type TransferAction = (typeof TRANSFER_ACTIONS)[number];

export const transferActionSchema = z.object({
  // Only used by terminate/suspend; ignored by resume/deprovision.
  reason: z.string().optional().default(''),
});
export type TransferActionInput = z.infer<typeof transferActionSchema>;

export interface AgreementDto {
  id: string;
  transfer_type: string;
  asset_id: string;
  contract_agreement_id: string;
  counter_party_address: string;
  connector_id: string;
  state: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MetricResource = 'assets' | 'policies' | 'contracts' | 'agreements' | 'transfers';

export interface MetricAvailability {
  available: boolean;
  checkedAt: string;
  limitReached: boolean;
}

export interface MetricsDto {
  assets: number | null;
  policies: number | null;
  contracts: number | null;
  agreements: number | null;
  transferStatuses: Record<string, number> | null;
  transferTotal: number | null;
  resources: Record<MetricResource, MetricAvailability>;
}

/* -------------------------------------------------------------------------- */
/* IdentityHub (participant-seeder integration)                               */
/* -------------------------------------------------------------------------- */

export const participantConfigSchema = z.object({
  participantKey: z.string().default(''),
  participantDomain: z.string().default(''),
  participantEdcDomain: z.string().default(''),
  participantDid: z.string().default(''),
  issuerDid: z.string().default(''),
});
export type ParticipantConfigInput = z.infer<typeof participantConfigSchema>;

export interface ParticipantConfigDto {
  participantDomain: string;
  participantEdcDomain: string;
  participantDid: string;
  issuerDid: string;
  participantKeySet: boolean;
}

export const credentialRequestTemplateSchema = z.object({
  name: z.string().regex(/\.json$/, 'Filename must end with .json'),
  content: z.record(z.unknown()),
});
export type CredentialRequestTemplateInput = z.infer<typeof credentialRequestTemplateSchema>;

export interface CredentialRequestTemplateDto {
  id: string;
  name: string;
  content: unknown;
  createdAt: string;
  updatedAt: string;
}
