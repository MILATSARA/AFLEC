import { describe, expect, it } from "vitest";
import {
  RESEND_THROTTLE_MS,
  TOKEN_TTL_MS,
  confirmUrl,
  hashToken,
  listUnsubscribeHeaders,
  looksLikeToken,
  makeToken,
  signUnsubscribe,
  throttled,
  tokenExpired,
  unsubscribeApiUrl,
  unsubscribePageUrl,
  verifyUnsubscribe,
} from "@/lib/newsletter";

const ID = "3f2b8a52-4c1e-4a35-9d16-0a6d2f7b9c11";

describe("jeton de confirmation", () => {
  it("génère un jeton aléatoire dont seule l'empreinte est stockée", () => {
    const a = makeToken();
    const b = makeToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reconnaît la forme d'un jeton et refuse le reste", () => {
    expect(looksLikeToken(makeToken().token)).toBe(true);
    expect(looksLikeToken("")).toBe(false);
    expect(looksLikeToken("court")).toBe(false);
    expect(looksLikeToken("x".repeat(43) + "'; drop table")).toBe(false);
  });

  it("expire après 7 jours et sans date d'envoi", () => {
    const now = Date.now();
    expect(tokenExpired(new Date(now - 1000).toISOString(), now)).toBe(false);
    expect(tokenExpired(new Date(now - TOKEN_TTL_MS - 1000).toISOString(), now)).toBe(true);
    expect(tokenExpired(null, now)).toBe(true);
    expect(tokenExpired("pas une date", now)).toBe(true);
  });

  it("limite le renvoi d'e-mail de confirmation à la même adresse", () => {
    const now = Date.now();
    expect(throttled(new Date(now - 60_000).toISOString(), now)).toBe(true);
    expect(throttled(new Date(now - RESEND_THROTTLE_MS - 1000).toISOString(), now)).toBe(false);
    expect(throttled(null, now)).toBe(false);
  });
});

describe("lien de désinscription signé", () => {
  const secret = "secret-de-test";

  it("accepte une signature valide", () => {
    expect(verifyUnsubscribe(ID, signUnsubscribe(ID, secret), secret)).toBe(true);
  });

  it("refuse une signature falsifiée, un autre identifiant ou un autre secret", () => {
    const sig = signUnsubscribe(ID, secret);
    expect(verifyUnsubscribe(ID, sig.slice(0, -2) + "xx", secret)).toBe(false);
    expect(verifyUnsubscribe("autre-id", sig, secret)).toBe(false);
    expect(verifyUnsubscribe(ID, sig, "autre-secret")).toBe(false);
  });

  it("refuse tout si le secret ou la signature est vide", () => {
    expect(verifyUnsubscribe(ID, signUnsubscribe(ID, secret), "")).toBe(false);
    expect(verifyUnsubscribe(ID, "", secret)).toBe(false);
  });

  it("construit les URL (page avec bouton, API un clic, confirmation) et les en-têtes List-Unsubscribe", () => {
    const base = "https://exemple.test/";
    expect(confirmUrl(base, "mg", "abc")).toBe("https://exemple.test/mg/newsletter/confirmer?token=abc");
    const page = unsubscribePageUrl(base, "en", ID, secret);
    expect(page).toContain(`/en/newsletter/desinscription?id=${ID}&sig=`);
    const api = unsubscribeApiUrl(base, ID, secret);
    expect(api).toContain("/api/newsletter/unsubscribe?id=");
    const headers = listUnsubscribeHeaders(api);
    expect(headers["List-Unsubscribe"]).toBe(`<${api}>`);
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
});
