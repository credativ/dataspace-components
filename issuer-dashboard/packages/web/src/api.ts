// SPDX-License-Identifier: Apache-2.0

import type {
  ConnectionCheckResultDto,
  CreateUserInput,
  DefinitionResourceType,
  DefinitionTemplateDto,
  IssuerConfigDto,
  IssuerConfigInput,
  UserDto,
  VerifyIssuerInput,
} from '@issuer-dashboard/shared';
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

/* issuer connection config */
export const configApi = {
  get: () => unwrap<IssuerConfigDto>(api.get('/config')),
  save: (input: IssuerConfigInput) => api.put('/config', input),
  verify: (input: VerifyIssuerInput) => unwrap<ConnectionCheckResultDto>(api.post('/config/verify', input)),
};

/* issuer service resources */
export const issuerApi = {
  issuers: () => unwrap<Record<string, unknown>[]>(api.get('/issuers')),
  createIssuer: (body: unknown) => unwrap<unknown>(api.post('/issuers', body)),
  deleteIssuer: (id: string) => api.delete(`/issuers/${encodeURIComponent(id)}`),

  attestations: () => unwrap<Record<string, unknown>[]>(api.get('/attestations')),
  createAttestation: (body: unknown) => unwrap<unknown>(api.post('/attestations', body)),
  deleteAttestation: (id: string) => api.delete(`/attestations/${encodeURIComponent(id)}`),

  credentialDefinitions: () => unwrap<Record<string, unknown>[]>(api.get('/credential-definitions')),
  createCredentialDefinition: (body: unknown) => unwrap<unknown>(api.post('/credential-definitions', body)),
  updateCredentialDefinition: (body: unknown) => unwrap<unknown>(api.put('/credential-definitions', body)),
  deleteCredentialDefinition: (id: string) => api.delete(`/credential-definitions/${encodeURIComponent(id)}`),

  issuedCredentials: () => unwrap<Record<string, unknown>[]>(api.get('/issued-credentials')),

  holders: () => unwrap<Record<string, unknown>[]>(api.get('/holders')),
  createHolder: (body: unknown) => unwrap<unknown>(api.post('/holders', body)),
  updateHolder: (body: unknown) => unwrap<unknown>(api.put('/holders', body)),
  deleteHolder: (id: string) => api.delete(`/holders/${encodeURIComponent(id)}`),
};

/* definition templates */
export const definitionsApi = {
  list: (resourceType: DefinitionResourceType) =>
    unwrap<DefinitionTemplateDto[]>(api.get(`/definitions/${resourceType}`)),
  save: (resourceType: DefinitionResourceType, name: string, content: unknown) =>
    unwrap<DefinitionTemplateDto>(api.put(`/definitions/${resourceType}/${encodeURIComponent(name)}`, content)),
  remove: (resourceType: DefinitionResourceType, name: string) =>
    api.delete(`/definitions/${resourceType}/${encodeURIComponent(name)}`),
};
