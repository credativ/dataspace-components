// SPDX-License-Identifier: Apache-2.0

import type { ApiResult, NegotiateInput, RequestTrace } from '@edc-dashboard/shared';
import axios from 'axios';
import { env } from '../../env.js';
import { saveAgreement } from '../agreementService.js';
import { EDC_VOCAB, delay, errStatus, firstEdcMessage, headers, querySpec, traced } from './client.js';

async function negotiateContract(input: NegotiateInput): Promise<ApiResult & { trace?: RequestTrace }> {
  const url = env.contractNegotiationUrl;

  let policy: Record<string, unknown>;
  if (input.fullPolicy) {
    policy = JSON.parse(input.fullPolicy) as Record<string, unknown>;
    if (!policy['@context']) policy['@context'] = 'http://www.w3.org/ns/odrl.jsonld';
    policy['odrl:assigner'] = { '@id': input.assigner };
    policy['odrl:target'] = { '@id': input.asset };
  } else {
    policy = {
      '@context': 'http://www.w3.org/ns/odrl.jsonld',
      '@id': input.policyId,
      '@type': 'odrl:Offer',
      'odrl:assigner': { '@id': input.assigner },
      'odrl:target': { '@id': input.asset },
    };
  }

  const body = {
    '@context': { '@vocab': EDC_VOCAB },
    '@type': 'ContractRequest',
    counterPartyAddress: input.endpoint,
    protocol: 'dataspace-protocol-http',
    policy,
  };

  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Contract negotiation process completed successfully', data: t.data, trace: t.trace }
    : { status: t.status, message: t.message ?? 'Contract negotiation failed', data: [], trace: t.trace };
}

const TERMINAL_STATES = ['FINALIZED', 'TERMINATED'];
const POLL_INTERVAL_MS = 2000;
const TIMEOUT_MS = 60000;

export async function getContractAgreement(id: string): Promise<ApiResult & { trace?: RequestTrace }> {
  const url = `${env.contractNegotiationUrl}/${id}`;
  const deadline = Date.now() + TIMEOUT_MS;

  await delay(2000);

  let lastTrace: RequestTrace | undefined;
  while (Date.now() < deadline) {
    const t = await traced('GET', url, null, () => axios.get(url, { headers: headers() }));
    lastTrace = t.trace;
    if (!t.ok) {
      return { status: t.status, message: t.message ?? 'Failed to poll negotiation', data: [], trace: lastTrace };
    }
    if (TERMINAL_STATES.includes((t.data as { state?: string } | undefined)?.state ?? '')) {
      return { status: 200, message: 'Contract agreement process completed successfully', data: t.data, trace: lastTrace };
    }
    await delay(POLL_INTERVAL_MS);
  }

  const lastState = (lastTrace?.responseData as { state?: string } | undefined)?.state ?? 'unknown';
  return {
    status: 408,
    message: `Contract negotiation did not reach FINALIZED within ${TIMEOUT_MS / 1000}s (last state: ${lastState})`,
    data: [],
    trace: lastTrace,
  };
}

/** Full negotiate flow: request → poll → cache the finalized agreement. */
export async function negotiateProcess(input: NegotiateInput): Promise<ApiResult> {
  const requests: RequestTrace[] = [];
  try {
    const negotiation = await negotiateContract(input);
    if (negotiation.trace) requests.push(negotiation.trace);
    if (negotiation.status !== 200) {
      return { status: negotiation.status, message: negotiation.message, data: [], requests };
    }

    const negotiationId = (negotiation.data as { '@id': string })['@id'];
    const agreement = await getContractAgreement(negotiationId);
    if (agreement.trace) requests.push(agreement.trace);
    if (agreement.status !== 200) {
      return { status: agreement.status, message: agreement.message, data: [], requests };
    }

    const a = agreement.data as Record<string, string>;
    try {
      await saveAgreement({
        agreementId: a['@id']!,
        transferType: 'HttpData-PULL',
        assetId: input.asset,
        contractAgreementId: a.contractAgreementId!,
        counterPartyAddress: a.counterPartyAddress!,
        connectorId: a.counterPartyId!,
        state: a.state!,
        description: input.description ?? null,
      });
    } catch {
      return { status: 500, message: 'Failed to save contract agreement', data: [], requests };
    }

    return { status: agreement.status, message: 'Contract agreement finalized!', data: [], requests };
  } catch (e) {
    return { status: errStatus(e), message: firstEdcMessage(e) ?? 'Negotiation failed', data: [], requests };
  }
}

/** All contract negotiations on the connector, straight from the management API. */
export async function getAllContractNegotiations(): Promise<ApiResult> {
  const url = `${env.contractNegotiationUrl}/request`;
  const t = await traced('POST', url, querySpec(), () => axios.post(url, querySpec(), { headers: headers() }));
  return t.ok ? { status: 200, data: t.data } : { status: t.status, message: t.message ?? 'Failed to fetch contract negotiations', data: [] };
}

/** Terminate a contract negotiation (only valid before it reaches a terminal state). */
export async function terminateNegotiation(id: string, reason?: string): Promise<ApiResult> {
  const url = `${env.contractNegotiationUrl}/${id}/terminate`;
  const body = { '@context': { '@vocab': EDC_VOCAB }, '@id': id, reason: reason?.trim() || 'terminated via dashboard' };
  const t = await traced('POST', url, body, () => axios.post(url, body, { headers: headers() }));
  return t.ok
    ? { status: 200, message: 'Negotiation terminate requested.' }
    : { status: t.status, message: t.message ?? 'Failed to terminate negotiation' };
}
