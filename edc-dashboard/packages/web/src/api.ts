// SPDX-License-Identifier: Apache-2.0

import type {
  AgreementDto,
  ApiResult,
  BasyxFetchInput,
  CreateAssetInput,
  CreateUserInput,
  CredentialRequestTemplateDto,
  FetchCatalogInput,
  MetricsDto,
  NegotiateInput,
  NewContractInput,
  ParticipantConfigDto,
  ParticipantConfigInput,
  PolicyTemplateDto,
  BasyxVerifyResultDto,
  ConnectionCheckResultDto,
  SettingsDto,
  SettingsInput,
  VerifyBasyxInput,
  VerifyIdentityHubInput,
  StartTransferInput,
  TransferAction,
  UserDto,
} from '@edc-dashboard/shared';
import { api } from './config';

async function unwrap<T>(p: Promise<{ data: { data?: T } }>): Promise<T> {
  const res = await p;
  return res.data.data as T;
}

/* auth */
export const authApi = {
  me: () => unwrap<{ id: string; name: string; email: string }>(api.get('/auth/me')),
  login: (email: string, password: string) => unwrap<UserDto>(api.post('/auth/login', { email, password })),
  logout: () => api.post('/auth/logout'),
};

/* users */
export const usersApi = {
  list: () => unwrap<UserDto[]>(api.get('/users')),
  create: (input: CreateUserInput) => unwrap<UserDto>(api.post('/users', input)),
  update: (id: string, input: Omit<CreateUserInput, 'password'> & { password?: string }) =>
    unwrap<UserDto>(api.put(`/users/${id}`, input)),
  remove: (id: string) => api.delete(`/users/${id}`),
};

/* settings */
export const settingsApi = {
  get: () => unwrap<SettingsDto>(api.get('/settings')),
  save: (input: SettingsInput) => unwrap<SettingsDto>(api.put('/settings', input)),
  verifyBasyx: (input: VerifyBasyxInput) => unwrap<BasyxVerifyResultDto>(api.post('/settings/basyx/verify', input)),
};

/* assets / policies / contracts */
export const edcApi = {
  assets: () => unwrap<Record<string, unknown>[]>(api.get('/assets')),
  createAsset: (input: CreateAssetInput) => api.post<ApiResult>('/assets', input).then((r) => r.data),
  deleteAsset: (id: string) => api.delete<ApiResult>(`/assets/${encodeURIComponent(id)}`).then((r) => r.data),
  previewAsset: (input: CreateAssetInput) =>
    unwrap<{ assetId: string; body: Record<string, unknown> }>(api.post('/assets/preview', input)),
  createAssetRaw: (body: unknown) => api.post<ApiResult>('/assets/raw', body).then((r) => r.data),
  fetchBaSyx: (input: BasyxFetchInput) =>
    unwrap<{ idShort: string; id: string; base64Id: string; description: string }[]>(api.post('/basyx/fetch-assets', input)),
  resolveDid: (did: string) => api.get('/did/resolve', { params: { did } }).then((r) => r.data),

  policies: () => api.get<ApiResult>('/policies').then((r) => r.data),
  createPolicy: (data: string) => api.post<ApiResult>('/policies', { data }).then((r) => r.data),
  policyTemplates: () => unwrap<PolicyTemplateDto[]>(api.get('/policy-templates')),
  renderPolicyTemplate: (name: string, values: Record<string, string>) =>
    unwrap<{ content: string }>(api.post('/policy-templates/render', { name, values })),
  deletePolicy: (id: string) => api.delete<ApiResult>(`/policies/${encodeURIComponent(id)}`).then((r) => r.data),

  contracts: () => api.get<ApiResult>('/contracts').then((r) => r.data),
  createContract: (input: NewContractInput) => api.post<ApiResult>('/contracts', input).then((r) => r.data),
  deleteContract: (id: string) => api.delete<ApiResult>(`/contracts/${encodeURIComponent(id)}`).then((r) => r.data),

  fetchCatalog: (input: FetchCatalogInput) => api.post<ApiResult>('/catalog/fetch', input).then((r) => r.data),
  negotiate: (input: NegotiateInput) => api.post<ApiResult>('/negotiate', input).then((r) => r.data),
  contractNegotiations: () => api.get<ApiResult>('/negotiations').then((r) => r.data),
  terminateNegotiation: (id: string, reason?: string) =>
    api.post<ApiResult>(`/negotiations/${encodeURIComponent(id)}/terminate`, { reason: reason ?? '' }).then((r) => r.data),
  transferProcesses: async () => {
    const { data } = await api.get<ApiResult>('/transfers');
    if (data.status !== 200 || !Array.isArray(data.data)) {
      throw new Error(data.message ?? 'Failed to load transfer processes');
    }
    return data;
  },
  transferAction: (id: string, action: TransferAction, reason?: string) =>
    api.post<ApiResult>(`/transfers/${encodeURIComponent(id)}/${action}`, { reason: reason ?? '' }).then((r) => r.data),
  startTransfer: (input: StartTransferInput) => api.post<ApiResult>('/transfers/start', input).then((r) => r.data),
  pullData: (endpoint: string, authorization: string) =>
    api
      .post<{ status: number; contentType: string; data: string; message?: string }>('/transfers/data', { endpoint, authorization })
      .then((r) => r.data),

  agreements: () => unwrap<AgreementDto[]>(api.get('/agreements')),
  deleteAgreement: (id: string) => api.delete(`/agreements/${id}`),
  contractAgreements: () => api.get<ApiResult>('/contract-agreements').then((r) => r.data),

  metrics: () => unwrap<MetricsDto>(api.get('/metrics')),
};

/* identity hub */
export const identityHubApi = {
  getConfig: () => unwrap<ParticipantConfigDto>(api.get('/identityhub/config')),
  saveConfig: (input: ParticipantConfigInput) => api.put('/identityhub/config', input),
  verifyConfig: (input: VerifyIdentityHubInput) =>
    unwrap<ConnectionCheckResultDto>(api.post('/identityhub/config/verify', input)),

  participants: () => unwrap<unknown[]>(api.get('/identityhub/participants')),
  createParticipant: (body: unknown) => unwrap<unknown>(api.post('/identityhub/participants', body)),
  deleteParticipant: (did: string) => api.delete(`/identityhub/participants/${encodeURIComponent(did)}`),

  credentials: (participantId: string) =>
    unwrap<unknown[]>(api.get('/identityhub/credentials', { params: { participantId } })),
  requestCredential: (participantId: string, body: unknown) =>
    unwrap<unknown>(api.post('/identityhub/credentials/request', body, { params: { participantId } })),

  queryDids: (participantId: string) =>
    unwrap<unknown[]>(api.post('/identityhub/dids/query', {}, { params: { participantId } })),
  patchDidEndpoint: (participantId: string, did: string, body: unknown) =>
    unwrap<unknown>(api.patch(`/identityhub/dids/${encodeURIComponent(did)}/endpoints`, body, { params: { participantId } })),

  templates: () => unwrap<CredentialRequestTemplateDto[]>(api.get('/identityhub/templates')),
  saveTemplate: (name: string, content: unknown) =>
    unwrap<CredentialRequestTemplateDto>(api.put(`/identityhub/templates/${encodeURIComponent(name)}`, content)),
  deleteTemplate: (name: string) => api.delete(`/identityhub/templates/${encodeURIComponent(name)}`),
};
