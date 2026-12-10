/**
 * Provenance del binario en ejecución (OPS-070).
 * Railway suele inyectar RAILWAY_GIT_COMMIT_SHA. CI puede pasar GIT_COMMIT / SOURCE_COMMIT.
 */
export function dakinisBuildInfo() {
  const commit = String(
    process.env.RAILWAY_GIT_COMMIT_SHA ||
      process.env.GIT_COMMIT ||
      process.env.SOURCE_COMMIT ||
      process.env.COMMIT_SHA ||
      ""
  )
    .trim()
    .slice(0, 64);
  const branch = String(process.env.RAILWAY_GIT_BRANCH || process.env.GIT_BRANCH || "")
    .trim()
    .slice(0, 120);
  const builtAt = String(process.env.BUILD_TIME || process.env.RAILWAY_DEPLOYMENT_ID || "")
    .trim()
    .slice(0, 120);

  return {
    ...(commit ? { commit, commitShort: commit.slice(0, 12) } : { commit: null }),
    ...(branch ? { branch } : {}),
    ...(builtAt ? { deployId: builtAt } : {})
  };
}
