import type { MetricsDto } from '@edc-dashboard/shared';
import axios from 'axios';
import { env } from '../../env.js';
import { headers, querySpec } from './client.js';

export async function getEDCMetrics(): Promise<MetricsDto> {
  const spec = querySpec();
  const h = headers();

  const [assetsRes, policiesRes, contractsRes, agreementsRes, transfersRes] = await Promise.allSettled([
    axios.post(`${env.assetUrl}/request`, spec, { headers: h }),
    axios.post(`${env.policyUrl}/request`, spec, { headers: h }),
    axios.post(`${env.contractUrl}/request`, spec, { headers: h }),
    axios.post(env.agreementsUrl, spec, { headers: h }),
    axios.post(`${env.transferProcessUrl}/request`, spec, { headers: h }),
  ]);

  const safeCount = (r: PromiseSettledResult<{ data: unknown }>): number | null =>
    r.status === 'fulfilled' && Array.isArray(r.value.data) ? r.value.data.length : null;

  const transferStatuses: Record<string, number> = {};
  if (transfersRes.status === 'fulfilled' && Array.isArray(transfersRes.value.data)) {
    for (const t of transfersRes.value.data as Array<Record<string, string>>) {
      const state = t.state ?? t['edc:state'] ?? 'UNKNOWN';
      transferStatuses[state] = (transferStatuses[state] ?? 0) + 1;
    }
  }

  return {
    assets: safeCount(assetsRes),
    policies: safeCount(policiesRes),
    contracts: safeCount(contractsRes),
    agreements: safeCount(agreementsRes),
    transferStatuses,
    transferTotal: Object.values(transferStatuses).reduce((a, b) => a + b, 0),
  };
}
