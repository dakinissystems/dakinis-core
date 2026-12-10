import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { describe, it } from "node:test";
import { dakinisSignUserToken } from "../src/api/auth-tenant.js";
import { authFamilyClosed, bindAuthVerifyFetch, dakinisAuthVerifyUrl } from "../src/lib/auth-family.js";
import { bindRevokedSessionRedis, isRevokedSession, platformSessionRevoked } from "../src/lib/revoked-sessions.js";

describe("sesión revocada en Core", { concurrency: 1 }, () => {
  it("el JWT de Core del canje conserva el sid de Auth", () => {
    const token = dakinisSignUserToken(
      { id: "user-1", business_id: "biz-1", role: "member", email: "a@b.c" },
      { sid: "family-exchange" }
    );
    const payload = jwt.decode(token);
    assert.equal(payload.sid, "family-exchange");
    assert.equal(payload.iss, "dakinis-core");
    const local = dakinisSignUserToken({
      id: "user-1",
      business_id: "biz-1",
      role: "member",
      email: "a@b.c",
    });
    assert.equal(jwt.decode(local).sid, undefined);
  });

  it("lee dakinis:revoked-sid y un sid vacío no corta", async () => {
    const store = new Map([["dakinis:revoked-sid:family-core", "1"]]);
    bindRevokedSessionRedis(async () => ({
      async get(key) {
        return store.get(key) || null;
      },
    }));
    assert.equal(await isRevokedSession("family-core"), true);
    assert.equal(await isRevokedSession(""), false);
    assert.equal(await isRevokedSession("family-live"), false);
    bindRevokedSessionRedis(null);
  });

  it("el canje ve el sid revocado y un payload sin sid no", async () => {
    const store = new Map([["dakinis:revoked-sid:family-exchange", "1"]]);
    bindRevokedSessionRedis(async () => ({
      async get(key) {
        return store.get(key) || null;
      },
    }));
    assert.equal(await platformSessionRevoked({ sid: "family-exchange" }), true);
    assert.equal(await platformSessionRevoked({ sub: "user-1" }), false);
    bindRevokedSessionRedis(null);
  });

  it("Auth 401 corta el canje aunque Redis no tenga el sid", async () => {
    const previous = process.env.DAKINIS_AUTH_URL;
    process.env.DAKINIS_AUTH_URL = "https://auth.example.test/auth";
    bindRevokedSessionRedis(async () => ({
      async get() {
        return null;
      },
    }));
    bindAuthVerifyFetch(async () => ({ status: 401 }));
    assert.equal(dakinisAuthVerifyUrl(), "https://auth.example.test/auth/verify");
    assert.equal(await authFamilyClosed("token", { sid: "family-live" }), true);
    bindAuthVerifyFetch(async () => {
      throw new Error("down");
    });
    assert.equal(await authFamilyClosed("token", { sid: "family-live" }), false);
    bindAuthVerifyFetch(null);
    bindRevokedSessionRedis(null);
    if (previous === undefined) delete process.env.DAKINIS_AUTH_URL;
    else process.env.DAKINIS_AUTH_URL = previous;
  });

  it("si Redis no responde, el token sigue", async () => {
    bindRevokedSessionRedis(async () => {
      throw new Error("down");
    });
    assert.equal(await isRevokedSession("family-down"), false);
    bindRevokedSessionRedis(null);
  });
});
