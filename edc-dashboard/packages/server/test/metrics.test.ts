// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { getEDCMetrics } from "../src/services/edc/metricsService.js";

vi.mock("axios", () => ({ default: { post: vi.fn() } }));
const post = vi.mocked(axios.post);

beforeEach(() => {
  post.mockReset();
});

describe("connector metrics availability", () => {
  it("counts successful collections and transfer states", async () => {
    post
      .mockResolvedValueOnce({ data: [{}, {}] })
      .mockResolvedValueOnce({ data: [{}] })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{}] })
      .mockResolvedValueOnce({
        data: [{ state: "STARTED" }, { "edc:state": "STARTED" }, {}],
      });
    const result = await getEDCMetrics();
    expect(result.assets).toBe(2);
    expect(result.contracts).toBe(0);
    expect(result.transferStatuses).toEqual({ STARTED: 2, UNKNOWN: 1 });
    expect(result.transferTotal).toBe(3);
    for (const resource of Object.values(result.resources)) {
      expect(resource.available).toBe(true);
      expect(Number.isNaN(Date.parse(resource.checkedAt))).toBe(false);
    }
  });

  it("distinguishes an empty connector from unavailable resources", async () => {
    post.mockResolvedValue({ data: [] });
    const result = await getEDCMetrics();
    expect(result.transferTotal).toBe(0);
    expect(result.transferStatuses).toEqual({});
    expect(Object.values(result.resources).every((r) => r.available)).toBe(
      true,
    );
  });

  it("preserves available counts through partial failures", async () => {
    post
      .mockResolvedValueOnce({ data: [{}] })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] })
      .mockRejectedValueOnce(new Error("offline"));
    const result = await getEDCMetrics();
    expect(result.assets).toBe(1);
    expect(result.policies).toBeNull();
    expect(result.resources.policies.available).toBe(false);
    expect(result.transferTotal).toBeNull();
    expect(result.transferStatuses).toBeNull();
  });

  it("does not report zeros when every upstream request fails", async () => {
    post.mockRejectedValue(new Error("offline"));
    const result = await getEDCMetrics();
    expect([
      result.assets,
      result.policies,
      result.contracts,
      result.agreements,
      result.transferTotal,
    ]).toEqual([null, null, null, null, null]);
    expect(Object.values(result.resources).every((r) => !r.available)).toBe(
      true,
    );
  });

  it.each([{}, null, "invalid", [null], ["invalid"]])(
    "rejects malformed collection %j",
    async (data) => {
      post.mockResolvedValue({ data });
      const result = await getEDCMetrics();
      expect(result.assets).toBeNull();
      expect(result.transferStatuses).toBeNull();
      expect(result.resources.transfers.available).toBe(false);
    },
  );

  it("marks a full query page as a lower bound", async () => {
    post.mockResolvedValue({ data: Array.from({ length: 1000 }, () => ({})) });
    const result = await getEDCMetrics();
    expect(result.assets).toBe(1000);
    expect(result.resources.assets.limitReached).toBe(true);
    expect(result.resources.transfers.limitReached).toBe(true);
  });
});
