import {
  dakinisHandleTenantLifecycleExport,
  dakinisHandleTenantLifecycleWipe
} from "../../api/tenant-lifecycle.js";

export function dakinisIsTenantLifecyclePath(path) {
  return (
    path === "/api/tenant/lifecycle/export" ||
    path === "/api/tenant/lifecycle/wipe" ||
    path === "/api/v1/tenant/lifecycle/export" ||
    path === "/api/v1/tenant/lifecycle/wipe"
  );
}

export async function dakinisHandleTenantLifecycleRoute(req, rawBody, path) {
  if (!dakinisIsTenantLifecyclePath(path)) return null;

  if (
    (path === "/api/tenant/lifecycle/export" || path === "/api/v1/tenant/lifecycle/export") &&
    req.method === "GET"
  ) {
    return dakinisHandleTenantLifecycleExport(req);
  }
  if (
    (path === "/api/tenant/lifecycle/wipe" || path === "/api/v1/tenant/lifecycle/wipe") &&
    req.method === "POST"
  ) {
    return dakinisHandleTenantLifecycleWipe(req, rawBody);
  }
  return null;
}
