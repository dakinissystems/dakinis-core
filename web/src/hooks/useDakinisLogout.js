import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { dakinisPerformClientLogout } from "@dakinis/shared/auth/client-logout.js";
import { useDakinisSession } from "../context/SessionContext.jsx";
import { dakinisClearEcosystemSession } from "@dakinissystems/shared-brand/sso";
import { dakinisClearAuthToken } from "../services/auth.js";
import { setIdpRefreshToken } from "../services/idp-auth.js";
import { dakinisApiBaseUrl } from "../services/api.js";

/**
 * Unified sign-out: clear session storage, legacy token, redirect to /login.
 */
export function useDakinisLogout() {
  const { session, logout: clearSession } = useDakinisSession();
  const navigate = useNavigate();

  return useCallback(
    () => {
      const token = session?.token;
      const revoke = token
        ? Promise.race([
            fetch(`${dakinisApiBaseUrl()}/api/auth/logout`, {
              method: "POST",
              headers: { Authorization: `Bearer ${token}` },
              keepalive: true,
            }).catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 1500)),
          ])
        : Promise.resolve();
      return revoke.finally(() =>
        dakinisPerformClientLogout({
          clearLocalSession: () => {
            clearSession();
            dakinisClearAuthToken();
            dakinisClearEcosystemSession();
            setIdpRefreshToken(null);
          },
          navigate: (to, opts) => navigate(to, opts),
        })
      );
    },
    [session, clearSession, navigate]
  );
}
