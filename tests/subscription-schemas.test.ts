import { describe, expect, it } from "vitest";
import { ABO_TERMS_VERSION, planAdminSchema, subscribeSchema, subscriptionUrl } from "@/lib/subscriptions/schemas";
import { pickList, pickText } from "@/lib/subscriptions/format";

const valid = {
  client: { name: "Aina Rakoto", email: "  Aina@Example.org ", phone: "", country: "", organisation: "" },
  planCode: "suivi-mensuel",
  locale: "fr",
  idempotencyKey: "A".repeat(24),
  acceptTerms: true,
  signerName: "Aina Rakoto",
};

describe("souscription : validation des saisies", () => {
  it("accepte une demande complète et normalise l'adresse e-mail", () => {
    const r = subscribeSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.client.email).toBe("aina@example.org");
  });

  it("exige l'acceptation explicite des conditions", () => {
    const r = subscribeSchema.safeParse({ ...valid, acceptTerms: false });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("terms_required");
  });

  it("refuse un code de formule douteux, une clé trop courte et une langue inconnue", () => {
    expect(subscribeSchema.safeParse({ ...valid, planCode: "../etc" }).success).toBe(false);
    expect(subscribeSchema.safeParse({ ...valid, idempotencyKey: "court" }).success).toBe(false);
    expect(subscribeSchema.safeParse({ ...valid, locale: "de" }).success).toBe(false);
  });

  it("refuse un nom ou une adresse invalide avec des clés d'erreur traduisibles", () => {
    const r = subscribeSchema.safeParse({ ...valid, client: { ...valid.client, name: "A", email: "pas-un-mail" } });
    expect(r.success).toBe(false);
    if (!r.success) {
      const messages = r.error.issues.map((i) => i.message);
      expect(messages).toContain("name_required");
      expect(messages).toContain("email_invalid");
    }
  });

  it("fixe la version des conditions acceptées", () => {
    expect(ABO_TERMS_VERSION).toBe("abo-1");
  });
});

describe("lien de suivi", () => {
  it("construit un lien absolu par langue, sans double barre ni caractère dangereux", () => {
    expect(subscriptionUrl("https://aflec.vercel.app/", "mg", "abc_DEF-123")).toBe("https://aflec.vercel.app/mg/abonnement/suivi/abc_DEF-123");
    expect(subscriptionUrl("https://x.test", "fr", "a/b?c")).toBe("https://x.test/fr/abonnement/suivi/a%2Fb%3Fc");
  });
});

describe("formule modifiable en administration", () => {
  const plan = {
    name: { fr: "Suivi mensuel", en: "", mg: "" },
    description: { fr: "", en: "", mg: "" },
    included: { fr: ["Mise à jour"], en: [], mg: [] },
    priceMga: 150_000,
    priceEurCents: null,
    interval: "mois",
    active: true,
  };

  it("accepte une formule valide et refuse un prix décimal, négatif ou une durée inconnue", () => {
    expect(planAdminSchema.safeParse(plan).success).toBe(true);
    expect(planAdminSchema.safeParse({ ...plan, priceMga: 150_000.5 }).success).toBe(false);
    expect(planAdminSchema.safeParse({ ...plan, priceMga: -1 }).success).toBe(false);
    expect(planAdminSchema.safeParse({ ...plan, interval: "semaine" }).success).toBe(false);
  });

  it("exige un nom français", () => {
    expect(planAdminSchema.safeParse({ ...plan, name: { fr: "", en: "x", mg: "" } }).success).toBe(false);
  });
});

describe("textes traduits d'une formule", () => {
  const value = { fr: "Bonjour", en: "Hello", mg: "" };
  it("choisit la langue demandée, avec repli sur le français", () => {
    expect(pickText(value, "en")).toBe("Hello");
    expect(pickText({ fr: "Bonjour" }, "mg")).toBe("Bonjour");
    expect(pickText(null, "fr")).toBe("");
    expect(pickList({ fr: ["a", "b"], en: [] }, "en")).toEqual(["a", "b"]);
    expect(pickList({ fr: ["a"], en: ["x"] }, "en")).toEqual(["x"]);
    expect(pickList(undefined, "fr")).toEqual([]);
  });
});
