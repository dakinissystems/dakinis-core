import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../db/query.js";
import { dakinisSqlOrderEmail } from "../db/dialect.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import { dakinisCurrentRequestId } from "./request-id.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";

const TENANT_USER_ROLES = new Set(["admin", "member"]);

export function dakinisNormalizeUserEmail(raw) {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function dakinisParseJson(rawBody) {
  try {
    return JSON.parse(rawBody || "{}");
  } catch {
    return null;
  }
}

/** Solo JWT del usuario humano del negocio con rol `admin`, no API keys. */
export function dakinisRequireTenantJwtAdmin(req) {
  const auth = req.dakinisAuth;
  if (!auth || auth.method !== "jwt") {
    return dakinisJsonError(
      403,
      "FORBIDDEN",
      "La gestion de usuarios del negocio requiere iniciar sesion como administrador (JWT), no API key"
    );
  }
  if (auth.role !== "admin") {
    return dakinisJsonError(403, "FORBIDDEN", "Solo el administrador del negocio puede gestionar usuarios");
  }
  return null;
}

function dakinisTenantUsersForbiddenIfPlatform(business) {
  if (String(business.type).toLowerCase() === "platform") {
    return dakinisJsonError(
      403,
      "FORBIDDEN",
      "Los usuarios de plataforma se gestionan con la API /api/platform/*"
    );
  }
  return null;
}

async function dakinisCountAdminsInBusiness(businessId) {
  const row = await dakinisQueryOne(
    `SELECT COUNT(*) AS n FROM users WHERE business_id = ? AND role = 'admin'`,
    [businessId]
  );
  const n = row?.n;
  return typeof n === "number" ? n : Number(n) || 0;
}

export async function dakinisHandleTenantUsersGet(req) {
  const bizErr = dakinisTenantUsersForbiddenIfPlatform(req.dakinisBusiness);
  if (bizErr) return bizErr;
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const orderEmail = dakinisSqlOrderEmail("email");
  const rows = await dakinisQueryAll(
    `SELECT id, email, role, created_at FROM users WHERE business_id = ? ORDER BY ${orderEmail}`,
    [req.dakinisBusiness.id]
  );

  return dakinisJsonSuccess({ users: rows }, req.dakinisBusiness.type, {
    businessId: req.dakinisBusiness.id,
    businessSlug: req.dakinisBusiness.slug
  });
}

export async function dakinisHandleTenantUsersPost(req, rawBody) {
  const bizErr = dakinisTenantUsersForbiddenIfPlatform(req.dakinisBusiness);
  if (bizErr) return bizErr;
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) {
    return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  }

  const email = dakinisNormalizeUserEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const role = typeof body.role === "string" ? body.role.trim().toLowerCase() : "member";

  if (typeof body.email === "string" && body.email.trim() && !email) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "email invalido");
  }
  if (!email || !password) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "email y password son obligatorios");
  }
  if (password.length < 8) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "password: minimo 8 caracteres");
  }
  if (!TENANT_USER_ROLES.has(role)) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "role debe ser admin o member");
  }

  const exists = await dakinisQueryOne("SELECT id FROM users WHERE lower(email) = lower(?)", [email]);
  if (exists) {
    return dakinisJsonError(409, "EMAIL_TAKEN", "Ya existe un usuario con ese email");
  }

  const id = `usr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const passwordHash = bcrypt.hashSync(password, 10);

  await dakinisRun(
    `INSERT INTO users (id, business_id, email, password_hash, role, totp_secret, totp_enabled)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
    [id, req.dakinisBusiness.id, email, passwordHash, role, 0]
  );

  await dakinisAuditLog({
    action: "tenant.user_create",
    tenantId: req.dakinisBusiness.id,
    userId: req.dakinisAuth?.userId || null,
    resourceType: "user",
    resourceId: id,
    targetEmail: email,
    targetRole: role,
    actorEmail: req.dakinisAuth?.email || null,
    requestId: dakinisCurrentRequestId(),
    result: "success"
  });

  const row = await dakinisQueryOne(`SELECT id, email, role, created_at FROM users WHERE id = ?`, [id]);

  return dakinisJsonSuccess({ user: row }, req.dakinisBusiness.type, {
    businessId: req.dakinisBusiness.id,
    businessSlug: req.dakinisBusiness.slug
  });
}

export async function dakinisHandleTenantUsersPatch(req, userId, rawBody) {
  const bizErr = dakinisTenantUsersForbiddenIfPlatform(req.dakinisBusiness);
  if (bizErr) return bizErr;
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const id = typeof userId === "string" ? userId.trim() : "";
  if (!id) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "id de usuario invalido");
  }

  const body = dakinisParseJson(rawBody);
  if (body === null) {
    return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  }

  const target = await dakinisQueryOne("SELECT * FROM users WHERE id = ? AND business_id = ?", [
    id,
    req.dakinisBusiness.id
  ]);

  if (!target) {
    return dakinisJsonError(404, "NOT_FOUND", "Usuario no encontrado en este negocio");
  }

  const roleIn =
    body.role !== undefined && typeof body.role === "string"
      ? body.role.trim().toLowerCase()
      : undefined;
  const newPassword = typeof body.password === "string" ? body.password : undefined;
  const emailIn = body.email !== undefined ? dakinisNormalizeUserEmail(body.email) : undefined;

  if (body.email !== undefined && !emailIn) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "email invalido");
  }
  if (roleIn !== undefined && !TENANT_USER_ROLES.has(roleIn)) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "role debe ser admin o member");
  }
  if (newPassword !== undefined && newPassword.length > 0 && newPassword.length < 8) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "password: minimo 8 caracteres");
  }

  if (roleIn !== undefined && roleIn !== target.role && target.role === "admin") {
    const admins = await dakinisCountAdminsInBusiness(req.dakinisBusiness.id);
    if (admins <= 1 && roleIn !== "admin") {
      return dakinisJsonError(400, "LAST_ADMIN", "Debe existir al menos un administrador en el negocio");
    }
  }

  const nextRole = roleIn !== undefined ? roleIn : target.role;
  let nextHash = target.password_hash;
  if (newPassword !== undefined && newPassword.length > 0) {
    nextHash = bcrypt.hashSync(newPassword, 10);
  }
  let nextEmail = target.email;
  if (emailIn && emailIn !== String(target.email || "").toLowerCase()) {
    const taken = await dakinisQueryOne("SELECT id FROM users WHERE lower(email) = lower(?) AND id <> ?", [
      emailIn,
      id
    ]);
    if (taken) {
      return dakinisJsonError(409, "EMAIL_TAKEN", "Ya existe un usuario con ese email");
    }
    nextEmail = emailIn;
  }

  const roleChanged = nextRole !== target.role;
  const emailChanged = nextEmail !== target.email;
  const passwordChanged = nextHash !== target.password_hash;

  await dakinisRun(
    `UPDATE users SET role = ?, password_hash = ?, email = ? WHERE id = ? AND business_id = ?`,
    [nextRole, nextHash, nextEmail, id, req.dakinisBusiness.id]
  );

  if (roleChanged || emailChanged || passwordChanged) {
    await dakinisAuditLog({
      action: roleChanged ? "tenant.user_role_change" : "tenant.user_update",
      tenantId: req.dakinisBusiness.id,
      userId: req.dakinisAuth?.userId || null,
      resourceType: "user",
      resourceId: id,
      previousRole: target.role,
      nextRole,
      emailChanged,
      passwordChanged,
      actorEmail: req.dakinisAuth?.email || null,
      requestId: dakinisCurrentRequestId(),
      result: "success"
    });
  }

  const row = await dakinisQueryOne(`SELECT id, email, role, created_at FROM users WHERE id = ?`, [id]);
  return dakinisJsonSuccess({ user: row }, req.dakinisBusiness.type, {
    businessId: req.dakinisBusiness.id,
    businessSlug: req.dakinisBusiness.slug
  });
}
