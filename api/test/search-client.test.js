import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dakinisSearchServiceAuthConfigured,
} from "../src/lib/search-client.js";

describe("search-client service auth", () => {
  it("reporta si falta la clave de servicio", () => {
    const prev = {
      a: process.env.DAKINIS_INTERNAL_SERVICE_KEY,
      b: process.env.DAKINIS_INTERNAL_API_KEY,
      c: process.env.INTERNAL_API_KEY,
    };
    delete process.env.DAKINIS_INTERNAL_SERVICE_KEY;
    delete process.env.DAKINIS_INTERNAL_API_KEY;
    delete process.env.INTERNAL_API_KEY;
    assert.equal(dakinisSearchServiceAuthConfigured(), false);
    process.env.DAKINIS_INTERNAL_SERVICE_KEY = "test-key";
    assert.equal(dakinisSearchServiceAuthConfigured(), true);
    if (prev.a === undefined) delete process.env.DAKINIS_INTERNAL_SERVICE_KEY;
    else process.env.DAKINIS_INTERNAL_SERVICE_KEY = prev.a;
    if (prev.b === undefined) delete process.env.DAKINIS_INTERNAL_API_KEY;
    else process.env.DAKINIS_INTERNAL_API_KEY = prev.b;
    if (prev.c === undefined) delete process.env.INTERNAL_API_KEY;
    else process.env.INTERNAL_API_KEY = prev.c;
  });
});
