// SPDX-License-Identifier: Apache-2.0

/**
 * EDC service layer. `edcService.ts` was split into cohesive per-domain modules;
 * this barrel keeps route imports compact and preserves the original public API.
 */
export * from './assetService.js';
export * from './policyService.js';
export * from './contractService.js';
export * from './catalogService.js';
export * from './negotiationService.js';
export * from './transferService.js';
export * from './basyxService.js';
export * from './metricsService.js';
export * from './didWebService.js';
