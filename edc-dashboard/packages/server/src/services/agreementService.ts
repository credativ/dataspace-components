// SPDX-License-Identifier: Apache-2.0

import type { AgreementDto, ApiResult } from '@edc-dashboard/shared';
import axios from 'axios';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { contractAgreements, type ContractAgreementRow } from '../db/schema.js';
import { env } from '../env.js';
import { EDC_VOCAB, headers, traced } from './edc/client.js';

function toDto(row: ContractAgreementRow): AgreementDto {
  return {
    id: row.id,
    transfer_type: row.transferType,
    asset_id: row.assetId,
    contract_agreement_id: row.contractAgreementId,
    counter_party_address: row.counterPartyAddress,
    connector_id: row.connectorId,
    state: row.state,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface SaveAgreementInput {
  agreementId: string;
  transferType: string;
  assetId: string;
  contractAgreementId: string;
  counterPartyAddress: string;
  connectorId: string;
  state: string;
  description: string | null;
}

export async function saveAgreement(input: SaveAgreementInput): Promise<void> {
  await db.insert(contractAgreements).values({
    agreementId: input.agreementId,
    transferType: input.transferType,
    assetId: input.assetId,
    contractAgreementId: input.contractAgreementId,
    counterPartyAddress: input.counterPartyAddress,
    connectorId: input.connectorId,
    state: input.state,
    description: input.description,
  });
}

export async function getAllAgreement(): Promise<AgreementDto[]> {
  const rows = await db.select().from(contractAgreements).orderBy(desc(contractAgreements.createdAt));
  return rows.map(toDto);
}

export async function deleteAgreement(id: string): Promise<boolean> {
  const rows = await db.delete(contractAgreements).where(eq(contractAgreements.id, id)).returning({ id: contractAgreements.id });
  return rows.length > 0;
}

/** Live contract agreements straight from the EDC connector. */
export async function getAllContractAgreements(): Promise<ApiResult> {
  const url = env.agreementsUrl;
  const body = { '@context': { '@vocab': EDC_VOCAB }, '@type': 'QuerySpec', offset: 0, limit: 50 };
  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message ?? 'Failed to fetch contract agreements', data: [] };
}
