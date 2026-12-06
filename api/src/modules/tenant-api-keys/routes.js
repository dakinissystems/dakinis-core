import {
  dakinisHandleTenantApiKeysDelete,
  dakinisHandleTenantApiKeysGet,
  dakinisHandleTenantApiKeysPost
} from "../../api/tenant-api-keys.js";

export function dakinisHandleTenantApiKeysRoute(req, rawBody, path) {
  const match =
    path === "/api/tenant/api-keys" ||
    path === "/api/v1/tenant/api-keys" ||
    path === "/api/v1/api-keys";

  if (!match) return null;

  if (req.method === "GET") return dakinisHandleTenantApiKeysGet(req);
  if (req.method === "POST") return dakinisHandleTenantApiKeysPost(req, rawBody);
  if (req.method === "DELETE") return dakinisHandleTenantApiKeysDelete(req, rawBody);
  return null;
}
