import { describe, expect, it } from "vitest";
import { leadSchema } from "../src/lib/validation/lead";
import { filledTooFast, hashIp, isRateLimited } from "../src/lib/rate-limit";
import { applicantMail, escapeHtml, ownerMail } from "../src/lib/resend/templates";
import { toCsv } from "../src/lib/csv";
import { formatPrice } from "../src/lib/format";
import { DELIVERY_MAX_DAYS, offers } from "../src/config/site";

const valid = {
  fullName: "Test Personne",
  email: "test@example.org",
  sector: "agriculture",
  service: "diagnostic",
  message: "Un message suffisamment long pour passer la validation.",
  consent: true,
  locale: "fr",
};

describe("validation", () => {
  it("accepte une demande valide", () => {
    expect(leadSchema.safeParse(valid).success).toBe(true);
  });
  it("refuse sans consentement", () => {
    expect(leadSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
  });
  it("refuse un message trop court ou trop long", () => {
    expect(leadSchema.safeParse({ ...valid, message: "court" }).success).toBe(false);
    expect(leadSchema.safeParse({ ...valid, message: "x".repeat(2001) }).success).toBe(false);
  });
  it("refuse un e-mail invalide", () => {
    expect(leadSchema.safeParse({ ...valid, email: "pas-un-email" }).success).toBe(false);
  });
});

describe("anti-spam", () => {
  it("limite à 3 demandes par heure", () => {
    expect(isRateLimited(2)).toBe(false);
    expect(isRateLimited(3)).toBe(true);
  });
  it("détecte un remplissage trop rapide", () => {
    expect(filledTooFast(1000, 2000)).toBe(true);
    expect(filledTooFast(1000, 10000)).toBe(false);
    expect(filledTooFast(NaN, 10000)).toBe(true);
  });
  it("hache l'IP sans la conserver en clair", () => {
    const h = hashIp("1.2.3.4", "sel");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("1.2.3.4");
    expect(hashIp("1.2.3.4", "autre")).not.toBe(h);
  });
});

describe("e-mails", () => {
  const data = { ...valid, organisation: "", phone: "", locale: "fr" as const };
  it("échappe le HTML", () => {
    expect(escapeHtml("<b>&")).toBe("&lt;b&gt;&amp;");
    expect(ownerMail({ ...data, message: "<script>x</script>" }).html).not.toContain("<script>");
  });
  it("accusé dans la langue du demandeur", () => {
    expect(applicantMail(data, 48, "Diagnostic").subject).toMatch(/reçu/);
    expect(applicantMail({ ...data, locale: "en" }, 48, "Diagnostic").subject).toMatch(/received/);
  });
});

describe("divers", () => {
  it("neutralise les formules CSV", () => {
    expect(toCsv([{ a: "=1+1" }])).toContain("'=1+1");
  });
  it("formate les prix en Ar", () => {
    expect(formatPrice(1500000, "fr")).toBe("1 500 000 Ar");
  });
  it("aucune offre ne dépasse le délai maximal", () => {
    expect(DELIVERY_MAX_DAYS).toBe(5);
    expect(offers.every((o) => o.deliveryDays >= 1 && o.deliveryDays <= DELIVERY_MAX_DAYS)).toBe(true);
  });
});
