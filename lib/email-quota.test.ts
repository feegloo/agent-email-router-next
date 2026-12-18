import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reserveEmailQuota } from "./email-quota";
vi.mock("@/lib/cloud-auth", () => ({ cloudAccessToken: async () => "test" }));
const mockFetch = vi.fn();
const today = new Date("2026-12-18T12:00:00Z");
beforeEach(() => {
  vi.stubEnv("ROUTES_GCS_BUCKET", "test-bucket");
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("atomically reserves first attempt of the day", async () => {
  mockFetch.mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(new Response("{}"));
  expect(await reserveEmailQuota(10, today)).toBe(true);
  expect(mockFetch.mock.calls[1][0]).toContain("ifGenerationMatch=0");
  expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({ count: 1 });
});
it("does not reserve after the daily limit", async () => {
  mockFetch.mockResolvedValueOnce(Response.json({ generation: "7" })).mockResolvedValueOnce(Response.json({ count: 10 }));
  expect(await reserveEmailQuota(10, today)).toBe(false);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});
it("retries a concurrent reservation using the updated count", async () => {
  mockFetch.mockResolvedValueOnce(new Response("", { status: 404 }))
    .mockResolvedValueOnce(new Response("", { status: 412 }))
    .mockResolvedValueOnce(Response.json({ generation: "8" }))
    .mockResolvedValueOnce(Response.json({ count: 1 }))
    .mockResolvedValueOnce(Response.json({}));
  expect(await reserveEmailQuota(10, today)).toBe(true);
  expect(mockFetch.mock.calls[4][0]).toContain("ifGenerationMatch=8");
  expect(JSON.parse(mockFetch.mock.calls[4][1].body)).toEqual({ count: 2 });
});
