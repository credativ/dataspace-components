// SPDX-License-Identifier: Apache-2.0

import Fastify from "fastify";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { edcRoutes } from "../src/routes/edc.js";
import { getAssets } from "../src/services/edc/index.js";

vi.mock("../src/plugins/auth.js", () => ({ requireAuth: async () => {} }));
vi.mock("../src/services/edc/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/edc/index.js")>()),
  getAssets: vi.fn(),
}));
const app = Fastify();
await app.register(edcRoutes);
afterEach(() => {
  vi.mocked(getAssets).mockReset();
});
afterAll(() => app.close());

describe("asset list response", () => {
  it("preserves upstream failures instead of returning an empty success", async () => {
    vi.mocked(getAssets).mockResolvedValue({
      status: 503,
      data: [],
      message: "Unavailable",
    });
    const response = await app.inject("/assets");
    expect(response.statusCode).toBe(503);
    expect(response.json().message).toBe("Unavailable");
  });
  it("rejects malformed successful responses", async () => {
    vi.mocked(getAssets).mockResolvedValue({ status: 200, data: {} });
    expect((await app.inject("/assets")).statusCode).toBe(502);
  });
  it("allows a genuinely empty collection", async () => {
    vi.mocked(getAssets).mockResolvedValue({ status: 200, data: [] });
    const response = await app.inject("/assets");
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual([]);
  });
});
