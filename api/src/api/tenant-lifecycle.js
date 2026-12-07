import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../db/query.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import { dakinisRequireTenantJwtAdmin } from "./tenant-users.js";
import { dakinisRequireSensitiveStepUp } from "./platform-reauth.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";

function dakinisParseJson(rawBody) {
  try {
    return JSON.parse(rawBody || "{}");
  } catch {
    return null;
  }
}

function dakinisParseConfig(business) {
  try {
    return JSON.parse(business?.config_json || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {{ config_json?: string } | null | undefined} business */
export function dakinisBusinessIsWiped(business) {
  const cfg = dakinisParseConfig(business);
  return Boolean(cfg?.lifecycle?.wipedAt);
}

function dakinisMeta(req) {
  return { businessId: req.dakinisBusiness.id, businessSlug: req.dakinisBusiness.slug };
}

async function dakinisSafeCount(sql, params) {
  try {
    const row = await dakinisQueryOne(sql, params);
    const n = row?.n;
    return typeof n === "number" ? n : Number(n) || 0;
  } catch {
    return null;
  }
}

async function dakinisSafeRun(sql, params) {
  try {
    await dakinisRun(sql, params);
    return true;
  } catch {
    return false;
  }
}

/**
 * GET /api/tenant/lifecycle/export — portability summary for the tenant.
 * Includes counts + fiscal invoice refs; no API key secrets.
 */
export async function dakinisHandleTenantLifecycleExport(req) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = {};
  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const businessId = req.dakinisBusiness.id;
  const cfg = dakinisParseConfig(req.dakinisBusiness);

  const [
    users,
    apiKeyCount,
    menuItemCount,
    tableCount,
    crmContactCount,
    waMessageCount,
    fiscalInvoiceCount,
    fiscalInvoices,
  ] = await Promise.all([
    dakinisQueryAll(
      `SELECT id, email, role, platform_user_id, created_at FROM users WHERE business_id = ? ORDER BY email`,
      [businessId]
    ).catch(() => []),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_api_keys WHERE business_id = ?`, [businessId]),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_menu_items WHERE business_id = ?`, [businessId]),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_tables WHERE business_id = ?`, [businessId]),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_crm_contacts WHERE business_id = ?`, [businessId]),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_whatsapp_messages WHERE business_id = ?`, [businessId]),
    dakinisSafeCount(`SELECT COUNT(*) AS n FROM tenant_fiscal_invoices WHERE business_id = ?`, [businessId]),
    dakinisQueryAll(
      `SELECT id, series, number, invoice_number, kind, status, created_at
       FROM tenant_fiscal_invoices WHERE business_id = ? ORDER BY created_at DESC LIMIT 500`,
      [businessId]
    ).catch(() => []),
  ]);

  try {
    await dakinisAuditLog({
      action: "tenant.lifecycle.exported",
      actorUserId: req.dakinisAuth.userId,
      businessId,
      resourceType: "business",
      resourceId: businessId,
      metadata: { userCount: users.length, fiscalInvoiceCount }
    });
  } catch {
    /* best-effort */
  }

  return dakinisJsonSuccess(
    {
      exported_at: new Date().toISOString(),
      schema: "dakinis.core.tenant.v1",
      business: {
        id: req.dakinisBusiness.id,
        slug: req.dakinisBusiness.slug,
        name: req.dakinisBusiness.name,
        type: req.dakinisBusiness.type,
        plan: req.dakinisBusiness.plan,
        wipedAt: cfg?.lifecycle?.wipedAt || null,
      },
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        role: u.role,
        platformUserId: u.platform_user_id || null,
        createdAt: u.created_at,
      })),
      counts: {
        apiKeys: apiKeyCount,
        menuItems: menuItemCount,
        tables: tableCount,
        crmContacts: crmContactCount,
        whatsappMessages: waMessageCount,
        fiscalInvoices: fiscalInvoiceCount,
      },
      fiscalInvoices: (fiscalInvoices || []).map((r) => ({
        id: r.id,
        series: r.series,
        number: r.number,
        invoiceNumber: r.invoice_number,
        kind: r.kind,
        status: r.status,
        createdAt: r.created_at,
      })),
      retention_note:
        "Fiscal invoices are retained for legal obligations; wipe redacts operational PII and revokes keys without deleting fiscal rows.",
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/**
 * POST /api/tenant/lifecycle/wipe — redact PII, revoke keys, mark wiped.
 * Preserves fiscal invoices and payroll slips.
 */
export async function dakinisHandleTenantLifecycleWipe(req, rawBody) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const confirm = String(body.confirm || body.confirmation || "").trim().toUpperCase();
  if (confirm !== "WIPE") {
    return dakinisJsonError(400, "CONFIRM_REQUIRED", 'Body must include confirm: "WIPE"');
  }

  const businessId = req.dakinisBusiness.id;
  if (dakinisBusinessIsWiped(req.dakinisBusiness)) {
    return dakinisJsonError(409, "ALREADY_WIPED", "Este negocio ya fue wiped");
  }

  const reason = String(body.reason || "owner_requested_wipe").slice(0, 500);
  const wipedAt = new Date().toISOString();
  const actorId = req.dakinisAuth.userId || null;

  await dakinisSafeRun(`DELETE FROM tenant_api_keys WHERE business_id = ?`, [businessId]);

  const localUsers = await dakinisQueryAll(`SELECT id FROM users WHERE business_id = ?`, [businessId]).catch(
    () => []
  );
  for (const u of localUsers) {
    await dakinisSafeRun(
      `UPDATE users SET email = ?, password_hash = ? WHERE id = ? AND business_id = ?`,
      [`deleted_user_${u.id}@deleted.dakinis.local`, "!", u.id, businessId]
    );
  }

  await dakinisSafeRun(
    `UPDATE tenant_crm_contacts
     SET first_name = 'redacted', last_name = '', phone = '', email = '', tags_json = '[]', updated_at = CURRENT_TIMESTAMP
     WHERE business_id = ?`,
    [businessId]
  );
  await dakinisSafeRun(
    `UPDATE tenant_crm_companies
     SET name = 'redacted', phone = '', email = '', vat_number = '', updated_at = CURRENT_TIMESTAMP
     WHERE business_id = ?`,
    [businessId]
  );
  await dakinisSafeRun(
    `UPDATE tenant_crm_activities SET notes = '' WHERE business_id = ?`,
    [businessId]
  );
  await dakinisSafeRun(
    `UPDATE tenant_whatsapp_contacts
     SET phone = 'redacted', display_name = NULL, wa_profile_name = NULL
     WHERE business_id = ?`,
    [businessId]
  );
  await dakinisSafeRun(
    `UPDATE tenant_whatsapp_messages
     SET peer_phone = 'redacted', body_text = NULL, payload_json = NULL
     WHERE business_id = ?`,
    [businessId]
  );
  await dakinisSafeRun(
    `UPDATE tenant_delivery_integrations
     SET api_key = NULL, refresh_token = NULL, webhook_secret = NULL, enabled = 0, status = 'disconnected'
     WHERE business_id = ?`,
    [businessId]
  );

  const cfg = dakinisParseConfig(req.dakinisBusiness);
  cfg.lifecycle = {
    ...(cfg.lifecycle || {}),
    wipedAt,
    wipedBy: actorId,
    reason,
  };
  await dakinisRun(`UPDATE business SET config_json = ? WHERE id = ?`, [
    JSON.stringify(cfg),
    businessId,
  ]);
  req.dakinisBusiness.config_json = JSON.stringify(cfg);

  try {
    await dakinisAuditLog({
      action: "tenant.lifecycle.wiped",
      actorUserId: actorId,
      businessId,
      resourceType: "business",
      resourceId: businessId,
      metadata: { reason, wipedAt }
    });
  } catch {
    /* best-effort */
  }

  return dakinisJsonSuccess(
    {
      wiped: true,
      wipedAt,
      retained: ["tenant_fiscal_invoices", "tenant_payroll_slips", "tenant_payroll_payments"],
      redacted: ["users", "crm", "whatsapp", "delivery_secrets", "api_keys"],
      retention_policy:
        "Operational PII redacted and API keys revoked; fiscal/payroll rows kept for legal retention.",
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}
