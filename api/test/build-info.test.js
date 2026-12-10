import assert from "node:assert/strict";
import test from "node:test";
import { dakinisBuildInfo } from "../src/lib/build-info.js";

test("health build refleja RAILWAY_GIT_COMMIT_SHA sin inventar valores", () => {
  const prev = {
    RAILWAY_GIT_COMMIT_SHA: process.env.RAILWAY_GIT_COMMIT_SHA,
    GIT_COMMIT: process.env.GIT_COMMIT,
    RAILWAY_GIT_BRANCH: process.env.RAILWAY_GIT_BRANCH
  };
  process.env.RAILWAY_GIT_COMMIT_SHA = "abcdef0123456789deadbeef";
  process.env.RAILWAY_GIT_BRANCH = "main";
  delete process.env.GIT_COMMIT;
  try {
    const info = dakinisBuildInfo();
    assert.equal(info.commit, "abcdef0123456789deadbeef");
    assert.equal(info.commitShort, "abcdef012345");
    assert.equal(info.branch, "main");
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
