import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-core-reauth-secret-32chars-min!!";
process.env.JWT_ISSUER = "platform-auth";
process.env.JWT_AUDIENCE = "dakinis-platform";

const {
  dakinisAssertReauthClaims,
  dakinisVerifyPlatformReauthToken,
  DAKINIS_REAUTH_PURPOSE
} = await import("../src/api/platform-reauth.js");

describe("platform reauth claims (Core)", () => {
  it("accepts fresh purpose=reauth for matching platform user", () => {
    const claims = {
      sub: "11111111-1111-1111-1111-111111111111",
      purpose: DAKINIS_REAUTH_PURPOSE,
      reauth_at: Math.floor(Date.now() / 1000),
      amr: ["pwd"]
    };
    const out = dakinisAssertReauthClaims(claims, "11111111-1111-1111-1111-111111111111");
    assert.equal(out.purpose, "reauth");
  });

  it("rejects access-shaped claims without purpose", () => {
    assert.throws(
      () =>
        dakinisAssertReauthClaims(
          { sub: "11111111-1111-1111-1111-111111111111", reauth_at: Math.floor(Date.now() / 1000) },
          "11111111-1111-1111-1111-111111111111"
        ),
      /reauth_token_invalid/
    );
  });

  it("rejects subject mismatch", () => {
    assert.throws(
      () =>
        dakinisAssertReauthClaims(
          {
            sub: "11111111-1111-1111-1111-111111111111",
            purpose: DAKINIS_REAUTH_PURPOSE,
            reauth_at: Math.floor(Date.now() / 1000)
          },
          "22222222-2222-2222-2222-222222222222"
        ),
      /reauth_token_subject_mismatch/
    );
  });

  it("rejects stale reauth_at", () => {
    assert.throws(
      () =>
        dakinisAssertReauthClaims(
          {
            sub: "11111111-1111-1111-1111-111111111111",
            purpose: DAKINIS_REAUTH_PURPOSE,
            reauth_at: Math.floor(Date.now() / 1000) - 10_000
          },
          "11111111-1111-1111-1111-111111111111"
        ),
      /reauth_token_expired/
    );
  });

  it("verifies HS256 platform reauth token", async () => {
    const token = jwt.sign(
      {
        sub: "11111111-1111-1111-1111-111111111111",
        purpose: DAKINIS_REAUTH_PURPOSE,
        reauth_at: Math.floor(Date.now() / 1000),
        iss: "platform-auth",
        aud: "dakinis-platform"
      },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: "5m" }
    );
    const claims = await dakinisVerifyPlatformReauthToken(token);
    assert.equal(claims.purpose, "reauth");
  });
});
