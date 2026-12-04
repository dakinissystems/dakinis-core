import { useState } from "react";
import { dakinisTenantPatchPortalSettings } from "../../services/tenant-intelligence.js";

export default function SettingsPortalCard({ session, portal, setPortal, onSaved }) {
  const [busy, setBusy] = useState(false);
  if (!portal) return null;

  const slug = portal.subdomain || session?.business?.slug || "";
  const enabled = portal.enabled === true;

  return (
    <div className="card" style={{ marginTop: "1rem" }}>
      <h3>Portal cliente</h3>
      {enabled ? <p className="kpi-label">Portal activado</p> : null}
      <label className="mockup-field">
        <span>Subdominio / slug público</span>
        <input
          value={slug}
          onChange={(ev) => setPortal((p) => ({ ...p, subdomain: ev.target.value }))}
        />
      </label>
      <p>
        URL:{" "}
        <a href={`/portal/${slug}`} target="_blank" rel="noreferrer">
          /portal/{slug}
        </a>
      </p>
      <button
        type="button"
        className="btn btn-outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const json = await dakinisTenantPatchPortalSettings(session, {
              enabled: true,
              subdomain: slug,
              features: portal.suggestedFeatures || portal.features
            });
            const next = json?.data?.portal || { ...portal, enabled: true, subdomain: slug };
            setPortal((p) => ({
              ...p,
              ...next,
              suggestedFeatures: json?.data?.suggestedFeatures || p.suggestedFeatures || next.features || []
            }));
            onSaved(enabled ? "Portal actualizado" : "Portal activado");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Guardando…" : enabled ? "Guardar portal" : "Activar portal"}
      </button>
    </div>
  );
}
