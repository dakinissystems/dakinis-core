import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dakinisApiKeyStorageRef,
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
});
