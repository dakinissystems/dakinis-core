import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  dakinisInternalBaseUrl,
  dakinisInternalFallbackBaseUrl,
  dakinisInternalRequest,
} from "../src/lib/internal-client.js";

const ORIGINAL = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
});

describe("dakinisInternalFallbackBaseUrl", () => {
  it("defaults to public gateway /internal", () => {
    delete process.env.DAKINIS_GATEWAY_URL;
    delete process.env.DAKINIS_PUBLIC_GATEWAY_URL;
    assert.equal(dakinisInternalFallbackBaseUrl(), "https://api.dakinissystems.com/internal");
  });

  it("prefers DAKINIS_GATEWAY_URL", () => {
    process.env.DAKINIS_GATEWAY_URL = "https://gw.example.com/";
    assert.equal(dakinisInternalFallbackBaseUrl(), "https://gw.example.com/internal");
  });
});

describe("dakinisInternalRequest mesh fallback", () => {
  it("retries via gateway when railway.internal fetch fails", async () => {
    process.env.DAKINIS_INTERNAL_URL = "http://dakinis-internal-api.railway.internal:4083";
    process.env.DAKINIS_GATEWAY_URL = "https://api.dakinissystems.com";
    process.env.DAKINIS_INTERNAL_SERVICE_KEY = "test-key";

    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      calls.push(String(url));
      if (String(url).includes("railway.internal")) {
        throw new TypeError("fetch failed");
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, via: "gateway" }),
      };
    };

    try {
      const res = await dakinisInternalRequest("/health");
      assert.equal(res.ok, true);
      assert.equal(res.status, 200);
      assert.equal(res.data?.via, "gateway");
      assert.equal(calls.length, 2);
      assert.match(calls[0], /railway\.internal/);
      assert.match(calls[1], /api\.dakinissystems\.com\/internal\/health/);
      assert.equal(dakinisInternalBaseUrl(), "http://dakinis-internal-api.railway.internal:4083");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
