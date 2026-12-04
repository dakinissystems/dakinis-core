import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLocale } from "../context/LocaleContext.jsx";
import { useDakinisSession } from "../context/SessionContext.jsx";
import { dakinisPersistEcosystemSession, dakinisPersistIdpTokens } from "@dakinissystems/shared-brand/sso";
import { dakinisPublicJsonFetch, DakinisApiError } from "../services/api.js";
import { dakinisResetAuthExpiredFlag } from "../services/auth-events.js";
import {
  dakinisResolveExchangeTenantRef,
  setIdpRefreshToken
} from "../services/idp-auth.js";
import { dakinisTrackEvent, DAKINIS_ANALYTICS_EVENTS } from "../utils/analytics.js";

/** A3: Hub launches with a one-time code — not a JWT in the hash. */
const SSO_CODE_PARAM = "dakinis_sso_code";
const HASH_TOKEN_KEY = "platform_token";

const ALLOWED_APP_PATHS = new Set([
  "/app/inventario",
  "/app/ventas",
  "/app/crm",
  "/app/whatsapp",
  "/app/dashboard",
  "/app/reportes"
]);

function dakinisAuthBaseUrl() {
  const raw =
    import.meta.env.VITE_DAKINIS_AUTH_URL ||
    import.meta.env.VITE_AUTH_URL ||
    (import.meta.env.PROD ? "https://auth.dakinissystems.com/auth" : "");
  return String(raw || "").replace(/\/$/, "");
}

function dakinisSafeAppPath(raw) {
  const value = String(raw || "").trim();
  if (!ALLOWED_APP_PATHS.has(value)) return "/app/dashboard";
  return value;
}

function readLegacyHashToken() {
  const hash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
  if (!hash) return "";
  return new URLSearchParams(hash).get(HASH_TOKEN_KEY) || "";
}

function clearSsoArtifactsFromUrl() {
  if (typeof window === "undefined" || !window.history.replaceState) return;
  const url = new URL(window.location.href);
  url.searchParams.delete(SSO_CODE_PARAM);
  url.hash = "";
  window.history.replaceState(null, "", url.pathname + url.search);
}

async function resolvePlatformToken(handoffCode, legacyToken) {
  if (handoffCode) {
    const base = dakinisAuthBaseUrl();
    if (!base) throw new Error("Auth URL not configured");
    const res = await fetch(`${base}/sso/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: handoffCode })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || "SSO handoff consume failed");
    }
    const token = String(data.accessToken || data.token || "").trim();
    if (!token) throw new Error("Auth did not return an access token");
    return { token, refreshToken: data.refreshToken || null };
  }
  if (legacyToken) return { token: legacyToken, refreshToken: null };
  return null;
}

/**
 * Hub → One SSO bridge (parity StreamAutomator HubSsoPage).
 * Query: dakinis_sso_code + optional path (/app/inventario|ventas|…).
 */
export default function HubSsoPage() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setSession } = useDakinisSession();
  const [error, setError] = useState("");
  const handledRef = useRef(false);

  const handoffCode = String(searchParams.get(SSO_CODE_PARAM) || "").trim();
  const legacyToken = readLegacyHashToken();
  const nextPath = dakinisSafeAppPath(
    searchParams.get("path") || searchParams.get("next") || ""
  );
  const tenantHint = String(searchParams.get("tenant") || searchParams.get("business") || "").trim();

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (handledRef.current) return;
      if (!handoffCode && !legacyToken) {
        setError(t("login.hubSsoMissingToken") || "No llegó código SSO desde el Hub.");
        return;
      }

      try {
        const idp = await resolvePlatformToken(handoffCode, legacyToken);
        if (cancelled || !idp?.token) return;

        if (idp.refreshToken) setIdpRefreshToken(idp.refreshToken);

        const idpPayload = (() => {
          try {
            const part = String(idp.token || "").split(".")[1];
            if (!part) return null;
            return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
          } catch {
            return null;
          }
        })();
        const emailHint = String(idpPayload?.email || idpPayload?.preferred_username || "").trim();
        let tenantRef = dakinisResolveExchangeTenantRef(emailHint, { token: idp.token }, tenantHint);
        if (!tenantRef) {
          const listed = await dakinisPublicJsonFetch("/api/auth/tenants", {
            method: "POST",
            headers: { Authorization: `Bearer ${idp.token}` }
          });
          const tenants = Array.isArray(listed?.data?.tenants) ? listed.data.tenants : [];
          if (tenants.length === 1 && tenants[0]?.slug) {
            tenantRef = String(tenants[0].slug);
          } else if (tenants.length > 1) {
            throw new Error(
              t("login.errors.idpTenants", {
                slugs: tenants.map((item) => item.slug).filter(Boolean).join(", ")
              }) || "Elige el negocio (varios tenants)."
            );
          }
        }
        if (!tenantRef) {
          throw new Error(t("login.errors.idpTenant") || "Falta el negocio (tenant) para el exchange.");
        }

        let json;
        try {
          json = await dakinisPublicJsonFetch("/api/auth/exchange", {
            method: "POST",
            headers: { Authorization: `Bearer ${idp.token}` },
            body: { businessSlug: tenantRef }
          });
        } catch (exchangeErr) {
          // Hint/JWT slug stale (e.g. Auth "default") — fall back to membership list once.
          if (
            exchangeErr instanceof DakinisApiError &&
            exchangeErr.code === "UNKNOWN_TENANT" &&
            !tenantHint
          ) {
            const listed = await dakinisPublicJsonFetch("/api/auth/tenants", {
              method: "POST",
              headers: { Authorization: `Bearer ${idp.token}` }
            });
            const tenants = Array.isArray(listed?.data?.tenants) ? listed.data.tenants : [];
            if (tenants.length === 1 && tenants[0]?.slug) {
              tenantRef = String(tenants[0].slug);
              json = await dakinisPublicJsonFetch("/api/auth/exchange", {
                method: "POST",
                headers: { Authorization: `Bearer ${idp.token}` },
                body: { businessSlug: tenantRef }
              });
            } else {
              throw exchangeErr;
            }
          } else {
            throw exchangeErr;
          }
        }
        const payload = json?.data;
        if (!payload?.token || !payload?.business?.type) {
          throw new Error(t("login.errors.incomplete") || "Exchange incompleto");
        }

        if (cancelled) return;
        handledRef.current = true;

        const nextSession = {
          token: payload.token,
          user: payload.user,
          business: payload.business,
          idp: { accessToken: idp.token, refreshToken: idp.refreshToken || null }
        };
        setSession(nextSession);
        dakinisResetAuthExpiredFlag();
        dakinisPersistEcosystemSession(nextSession);
        dakinisPersistIdpTokens({
          accessToken: idp.token,
          refreshToken: idp.refreshToken || null
        });
        dakinisTrackEvent(DAKINIS_ANALYTICS_EVENTS.LOGIN_SUCCESS, {
          role: payload.user?.role,
          businessType: payload.business?.type,
          viaIdp: true,
          viaHubSso: true
        });
        clearSsoArtifactsFromUrl();
        navigate(nextPath, { replace: true });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DakinisApiError && err.code === "UNKNOWN_TENANT") {
          setError(`Negocio no existe en Core. Revisa el seed / slug.`);
        } else {
          setError(err instanceof Error ? err.message : "Hub SSO failed");
        }
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [handoffCode, legacyToken, nextPath, tenantHint, navigate, setSession, t]);

  return (
    <section className="modules">
      <div className="container">
        <h2>{t("ecosystemLaunch.title") || "Dakinis One"}</h2>
        {error ? (
          <>
            <p className="lead">{error}</p>
            <button type="button" className="btn btn-outline" onClick={() => navigate("/login", { replace: true })}>
              {t("app.goLogin") || "Ir a login"}
            </button>
          </>
        ) : (
          <p className="lead muted">{t("ecosystemLaunch.redirecting") || "Abriendo con tu sesión Dakinis…"}</p>
        )}
      </div>
    </section>
  );
}
