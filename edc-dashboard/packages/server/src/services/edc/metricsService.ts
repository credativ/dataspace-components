// SPDX-License-Identifier: Apache-2.0

import type { MetricAvailability, MetricsDto } from "@edc-dashboard/shared";
import axios from "axios";
import { env } from "../../env.js";
import { headers, querySpec } from "./client.js";

export async function getEDCMetrics(): Promise<MetricsDto> {
  const spec = querySpec();
  const fetchResource = async (url: string) => {
    let rows: Record<string, unknown>[] | null = null;
    try {
      const { data } = await axios.post(url, spec, {
        headers: headers(),
        timeout: 15000,
      });
      if (
        Array.isArray(data) &&
        data.every(
          (row) =>
            row !== null && typeof row === "object" && !Array.isArray(row),
        )
      ) {
        rows = data;
      }
    } catch {
      // A failed resource must not masquerade as an empty collection.
    }
    const availability: MetricAvailability = {
      available: rows !== null,
      checkedAt: new Date().toISOString(),
      limitReached: rows !== null && rows.length >= spec.limit,
    };
    return { rows, availability };
  };
  const [assets, policies, contracts, agreements, transfers] =
    await Promise.all([
      fetchResource(`${env.assetUrl}/request`),
      fetchResource(`${env.policyUrl}/request`),
      fetchResource(`${env.contractUrl}/request`),
      fetchResource(env.agreementsUrl),
      fetchResource(`${env.transferProcessUrl}/request`),
    ]);
  const transferStatuses: Record<string, number> | null = transfers.rows
    ? Object.create(null)
    : null;
  for (const transfer of transfers.rows ?? []) {
    const state = String(transfer.state ?? transfer["edc:state"] ?? "UNKNOWN");
    transferStatuses![state] = (transferStatuses![state] ?? 0) + 1;
  }
  return {
    assets: assets.rows?.length ?? null,
    policies: policies.rows?.length ?? null,
    contracts: contracts.rows?.length ?? null,
    agreements: agreements.rows?.length ?? null,
    transferStatuses,
    transferTotal: transfers.rows?.length ?? null,
    resources: {
      assets: assets.availability,
      policies: policies.availability,
      contracts: contracts.availability,
      agreements: agreements.availability,
      transfers: transfers.availability,
    },
  };
}
