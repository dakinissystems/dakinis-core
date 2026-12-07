import { randomBytes } from "node:crypto";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../db/query.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import { dakinisRequireTenantJwtAdmin } from "./tenant-users.js";
import { dakinisRequireSensitiveStepUp } from "./platform-reauth.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";

/** Operational product tables — FK-safe delete order. Legal/financial tables excluded. */
const WIPE_DELETE_MANIFEST = [
  "tenant_domain_outbox",
  "tenant_delivery_jobs",
  "tenant_delivery_integrations",
  "tenant_whatsapp_messages",
  "tenant_whatsapp_contacts",
  "tenant_crm_activities",
  "tenant_crm_contacts",
  "tenant_crm_companies",
  "tenant_supply_alerts",
  "tenant_supply_deliveries",
  "tenant_table_sessions",
  "tenant_price_list_items",
  "tenant_price_lists",
  "tenant_menu_item_modifiers",
  "tenant_menu_prices",
  "tenant_menu_items",
  "tenant_menu_categories",
  "tenant_menu_modifiers",
  "tenant_tables",
  "tenant_stock_movements",
  "tenant_production_batches",
  "tenant_recipes",
  "tenant_stock_items",
  "ai_usage",
  "tenant_pending_actions",
  "tenant_automation_rules",
  "tenant_ai_usage_log",
];

const RETAINED = [
  "business",
  "users",
  "tenant_subscriptions",
  "tenant_audit_logs",
  "tenant_fiscal_settings",
  "tenant_fiscal_invoices",
  "tenant_fiscal_events",
  "tenant_payroll_*",
  "tenant_restaurant_cash_day",
  "tenant_records(entity=restaurant_invoice)",
];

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

async function dakinisSafeDeleteBusinessRows(table, businessId) {
  try {
    const before = await dakinisSafeCount(`SELECT COUNT(*) AS n FROM ${table} WHERE business_id = ?`, [
      businessId,
    ]);
    await dakinisRun(`DELETE FROM ${table} WHERE business_id = ?`, [businessId]);
    return { table, deleted: before ?? true, ok: true };
  } catch {
    return { table, deleted: null, ok: false, skipped: true };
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
      metadata: { userCount: users.length, fiscalInvoiceCount },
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
      retained: RETAINED,
      retention_note:
        "Fiscal/payroll and cash_day rows are retained for legal obligations; wipe deletes operational product data and revokes keys.",
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/**
 * POST /api/tenant/lifecycle/wipe — delete operational product data, revoke keys, mark wiped.
 * Preserves fiscal/payroll/cash_day/subscriptions/users (anonymized)/audit.
 */
export async function dakinisHandleTenantLifecycleWipe(req, rawBody) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const confirm = String(body.confirm || body.confirmation || "").trim().toUpperCase();
  const confirmSlug = String(body.confirmSlug || body.slug || "").trim();
  if (confirm !== "WIPE") {
    return dakinisJsonError(400, "CONFIRM_REQUIRED", 'Body must include confirm: "WIPE"');
  }
  if (!confirmSlug || confirmSlug.toLowerCase() !== String(req.dakinisBusiness.slug || "").toLowerCase()) {
    return dakinisJsonError(
      400,
      "CONFIRM_SLUG_REQUIRED",
      "Body must include confirmSlug matching the business slug"
    );
  }

  const businessId = req.dakinisBusiness.id;
  if (dakinisBusinessIsWiped(req.dakinisBusiness)) {
    return dakinisJsonError(409, "ALREADY_WIPED", "Este negocio ya fue wiped");
  }

  const reason = String(body.reason || "owner_requested_wipe").slice(0, 500);
  const wipedAt = new Date().toISOString();
  const actorId = req.dakinisAuth.userId || null;
  const revokeApiKeys = body.revokeApiKeys !== false;

  const deleted = [];

  if (revokeApiKeys) {
    deleted.push(await dakinisSafeDeleteBusinessRows("tenant_api_keys", businessId));
  }

  for (const table of WIPE_DELETE_MANIFEST) {
    deleted.push(await dakinisSafeDeleteBusinessRows(table, businessId));
  }

  // Keep restaurant_invoice entities; drop other tenant_records (orders, leads, …).
  try {
    const before = await dakinisSafeCount(
      `SELECT COUNT(*) AS n FROM tenant_records WHERE business_id = ? AND entity <> ?`,
      [businessId, "restaurant_invoice"]
    );
    await dakinisRun(`DELETE FROM tenant_records WHERE business_id = ? AND entity <> ?`, [
      businessId,
      "restaurant_invoice",
    ]);
    deleted.push({ table: "tenant_records(non-invoice)", deleted: before, ok: true });
  } catch {
    deleted.push({ table: "tenant_records(non-invoice)", deleted: null, ok: false, skipped: true });
  }

  const localUsers = await dakinisQueryAll(`SELECT id FROM users WHERE business_id = ?`, [businessId]).catch(
    () => []
  );
  for (const u of localUsers) {
    await dakinisRun(
      `UPDATE users SET email = ?, password_hash = ? WHERE id = ? AND business_id = ?`,
      [`deleted_user_${u.id}@deleted.dakinis.local`, "!", u.id, businessId]
    ).catch(() => {});
  }

  const newPublicToken = `pub_${randomBytes(16).toString("hex")}`;
  await dakinisRun(
    `UPDATE tenant_restaurant_profile
     SET venue_name = NULL, allergies_json = '[]', public_token = ?, updated_at = CURRENT_TIMESTAMP
     WHERE business_id = ?`,
    [newPublicToken, businessId]
  ).catch(() => {});

  const cfg = dakinisParseConfig(req.dakinisBusiness);
  const nextConfig = {
    hubProducts: cfg.hubProducts,
    lifecycle: {
      wipedAt,
      wipedBy: actorId,
      reason,
      status: "wiped",
    },
  };
  await dakinisRun(`UPDATE business SET config_json = ? WHERE id = ?`, [
    JSON.stringify(nextConfig),
    businessId,
  ]);
  req.dakinisBusiness.config_json = JSON.stringify(nextConfig);

  try {
    await dakinisAuditLog({
      action: "tenant.lifecycle.wiped",
      actorUserId: actorId,
      businessId,
      resourceType: "business",
      resourceId: businessId,
      metadata: {
        reason,
        wipedAt,
        deleted: deleted.filter((d) => d.ok && d.deleted !== null),
        retained: RETAINED,
      },
    });
  } catch {
    /* best-effort persist */
  }

  return dakinisJsonSuccess(
    {
      wiped: true,
      wipedAt,
      retained: RETAINED,
      deleted: deleted.map((d) => ({
        table: d.table,
        deleted: d.deleted,
        skipped: Boolean(d.skipped),
      })),
      retention_policy:
        "Operational product data deleted and API keys revoked; fiscal/payroll/cash_day/subscriptions/audit retained; local users anonymized.",
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}
