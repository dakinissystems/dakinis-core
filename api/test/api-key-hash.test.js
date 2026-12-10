import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dakinisApiKeyLegacyStats,
  dakinisApiKeyStorageRef,
  dakinisClassifyApiKeyRow,
  dakinisHashApiKey,
  dakinisIsHashedApiKeyRow
} from "../src/lib/api-key-crypto.js";

describe("hash de API keys", () => {
  it("el secreto no se puede reconstruir desde el hash ni desde el storage ref", () => {
    const secret = "dak_tk_abcdefghijklmnopqrstuvwx";
    const hash = dakinisHashApiKey(secret);
    assert.equal(hash.length, 64);
    assert.equal(hash.includes(secret), false);
    const ref = dakinisApiKeyStorageRef(hash);
    assert.equal(ref.startsWith("hashed:"), true);
    assert.equal(ref.includes(secret), false);
    assert.equal(
      dakinisIsHashedApiKeyRow({ key_value: ref, key_hash: hash }),
      true
    );
    assert.equal(
      dakinisIsHashedApiKeyRow({ key_value: secret, key_hash: null }),
      false
    );
  });

  it("stats legacy no incluyen secretos (DEV-H1-LEGACY)", () => {
    const hash = dakinisHashApiKey("dak_tk_secret_one______________");
    const stats = dakinisApiKeyLegacyStats([
      { key_value: dakinisApiKeyStorageRef(hash), key_hash: hash },
      { key_value: "dak_tk_still_cleartext______", key_hash: null },
      { key_value: "dak_tk_partial______________", key_hash: hash }
    ]);
    assert.deepEqual(stats, {
      total: 3,
      hashed: 1,
      hashedPartial: 1,
      legacyCleartext: 1
    });
    assert.equal(dakinisClassifyApiKeyRow({ key_value: "x", key_hash: null }), "legacy_cleartext");
    assert.equal(JSON.stringify(stats).includes("dak_tk_"), false);
  });
});
