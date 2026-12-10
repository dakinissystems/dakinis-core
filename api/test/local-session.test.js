import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bindLocalSessions,
  isCoreLocalSid,
  localSessionOpen,
  openLocalSession,
  revokeLocalSession,
} from "../src/lib/local-sessions.js";
import { dakinisOnboardingEmailHtml } from "../src/adapters/email/resend-mail.js";

describe("sesión local de Core", { concurrency: 1 }, () => {
  it("cerrar la sesión invalida ese sid", async () => {
    bindLocalSessions(new Map());
    const sid = await openLocalSession("usr_1");
    assert.equal(isCoreLocalSid(sid), true);
    assert.equal(await localSessionOpen(sid), true);
    assert.equal(await revokeLocalSession(sid), true);
    assert.equal(await localSessionOpen(sid), false);
    assert.equal(await localSessionOpen("family-auth"), true);
    bindLocalSessions(null);
  });

  it("el correo de alta no lleva la contraseña", () => {
    const html = dakinisOnboardingEmailHtml({
      businessName: "Clínica",
      businessSlug: "clinica",
      tempPassword: "clave-secreta",
      resetUrl: "https://core.dakinissystems.com/login",
    });
    assert.equal(html.includes("clave-secreta"), false);
    assert.equal(html.includes("https://core.dakinissystems.com/login"), true);
  });
});
