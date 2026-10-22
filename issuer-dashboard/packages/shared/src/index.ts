// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Generic API envelope                                                       */
/* -------------------------------------------------------------------------- */

export interface ApiResult<T = unknown> {
  status: number;
  message?: string;
  data?: T;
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
/* Issuer connection config                                                   */
/* -------------------------------------------------------------------------- */

export const issuerConfigSchema = z.object({
  // Empty issuerKey on write means "keep the existing key" (write-only key UX).
  issuerKey: z.string().default(''),
  issuerDomain: z.string().default(''),
  issuerAdminDomain: z.string().default(''),
  issuerDid: z.string().default(''),
});
export type IssuerConfigInput = z.infer<typeof issuerConfigSchema>;

/** Issuer config as returned to the client — the API key is never echoed. */
export interface IssuerConfigDto {
  issuerDomain: string;
  issuerAdminDomain: string;
  issuerDid: string;
  issuerKeySet: boolean;
}

/** Probe the Issuer Service reachability + API key. */
export const verifyIssuerSchema = z.object({
  issuerDomain: z.string().min(1),
  // Empty means "use the stored key" (mirrors the write-only key UX).
  issuerKey: z.string().optional().default(''),
});
export type VerifyIssuerInput = z.infer<typeof verifyIssuerSchema>;

export interface ConnectionCheckStepDto {
  name: string;
  ok: boolean;
  detail: string;
}
export interface ConnectionCheckResultDto {
  ok: boolean;
  steps: ConnectionCheckStepDto[];
}

/* -------------------------------------------------------------------------- */
/* Definition templates (DB-backed replacement for on-disk definition files)  */
/* -------------------------------------------------------------------------- */

export const DEFINITION_RESOURCE_TYPES = ['attestations', 'credentials', 'participants'] as const;
export type DefinitionResourceType = (typeof DEFINITION_RESOURCE_TYPES)[number];

export const definitionTemplateSchema = z.object({
  resourceType: z.enum(DEFINITION_RESOURCE_TYPES),
  name: z.string().regex(/\.json$/, 'Filename must end with .json'),
  content: z.record(z.unknown()),
});
export type DefinitionTemplateInput = z.infer<typeof definitionTemplateSchema>;

export interface DefinitionTemplateDto {
  id: string;
  resourceType: DefinitionResourceType;
  name: string;
  content: unknown;
  createdAt: string;
  updatedAt: string;
}
