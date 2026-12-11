import { describe, expect, it } from "vitest";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import {
  DeliveryDaysError,
  addDays,
  assertDeliveryDays,
  balanceCents,
  buildContractBody,
  canAcceptQuote,
  canSign,
  clockStart,
  defaultValidUntil,
  depositCents,
  docYear,
  dueAt,
  effectiveQuoteStatus,
  estimateDeadlines,
  formatDocNumber,
  formatMoney,
  isGapless,
  lineTotal,
  lotsContiguous,
  madagascarDate,
  parseDocNumber,
  priceCart,
  scheduleLots,
  summarizeOrder,
  toMinor,
  validateDraft,
  orderSubmitSchema,
  briefSchema,
  type CatalogService,
} from "@/lib/commercial";

const D = (iso: string) => new Date(iso);

describe("horloge des 5 jours", () => {
  it("n'est pas démarrée sans signature ET sans acompte", () => {
    expect(clockStart(null, null)).toBeNull();
    expect(clockStart(D("2026-12-01T08:00:00Z"), null)).toBeNull();
    expect(clockStart(null, D("2026-12-01T08:00:00Z"))).toBeNull();
  });

  it("démarre au plus tard des deux événements", () => {
    const signed = D("2026-12-01T08:00:00Z");
    const deposit = D("2026-12-03T10:00:00Z");
    expect(clockStart(signed, deposit)).toEqual(deposit);
    expect(clockStart(deposit, signed)).toEqual(deposit);
  });

  it("l'échéance est le départ + N jours calendaires, N <= DELIVERY_MAX_DAYS", () => {
    const start = D("2026-12-01T08:00:00Z");
    expect(dueAt(start, 5)).toEqual(D("2026-12-06T08:00:00Z"));
    expect(dueAt(start, 1)).toEqual(D("2026-12-02T08:00:00Z"));
    expect(DELIVERY_MAX_DAYS).toBe(5);
  });

  it("refuse toute ligne à 6 jours, avec une erreur claire", () => {
    expect(() => assertDeliveryDays(6)).toThrow(DeliveryDaysError);
    expect(() => dueAt(new Date(), 6)).toThrow(/entre 1 et 5/);
    expect(() => assertDeliveryDays(0)).toThrow(DeliveryDaysError);
    expect(() => assertDeliveryDays(2.5)).toThrow(DeliveryDaysError);
    expect(() => assertDeliveryDays(Number.NaN)).toThrow(DeliveryDaysError);
    expect(assertDeliveryDays(5)).toBe(5);
  });

  it("traverse un changement de mois et d'année en jours calendaires", () => {
    expect(addDays(D("2026-12-29T00:00:00Z"), 5)).toEqual(D("2027-01-03T00:00:00Z"));
  });

  it("enchaîne les lots : le lot n démarre à la livraison validée du lot n-1", () => {
    const start = D("2026-12-01T00:00:00Z");
    const lots = [
      { lotNo: 1, deliveryDays: 5, deliveredAt: D("2026-12-04T00:00:00Z") },
      { lotNo: 2, deliveryDays: 4 },
      { lotNo: 3, deliveryDays: 5 },
    ];
    const s = scheduleLots(lots, start, D("2026-12-05T00:00:00Z"));
    expect(s[0].state).toBe("livre");
    expect(s[0].dueAt).toEqual(D("2026-12-06T00:00:00Z"));
    expect(s[1].startAt).toEqual(D("2026-12-04T00:00:00Z"));
    expect(s[1].dueAt).toEqual(D("2026-12-08T00:00:00Z"));
    expect(s[1].state).toBe("en_cours");
    expect(s[2].startAt).toBeNull();
    expect(s[2].state).toBe("a_venir");
  });

  it("signale un lot en retard et ne démarre rien sans horloge", () => {
    const late = scheduleLots([{ lotNo: 1, deliveryDays: 5 }], D("2026-12-01T00:00:00Z"), D("2026-12-07T00:00:00Z"));
    expect(late[0].state).toBe("en_retard");
    const idle = scheduleLots([{ lotNo: 1, deliveryDays: 5 }], null);
    expect(idle[0].startAt).toBeNull();
    expect(idle[0].dueAt).toBeNull();
    expect(idle[0].state).toBe("a_venir");
  });

  it("refuse un lot de plus de 5 jours dans le calendrier", () => {
    expect(() => scheduleLots([{ lotNo: 1, deliveryDays: 6 }], new Date())).toThrow(DeliveryDaysError);
  });

  it("estime les dates limites cumulées d'une commande", () => {
    const d = estimateDeadlines(D("2026-12-01T00:00:00Z"), [{ deliveryDays: 5 }, { deliveryDays: 3 }]);
    expect(d[0]).toEqual(D("2026-12-06T00:00:00Z"));
    expect(d[1]).toEqual(D("2026-12-09T00:00:00Z"));
  });

  it("la date de Madagascar suit UTC+3", () => {
    expect(madagascarDate(D("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
    expect(madagascarDate(D("2026-12-31T20:59:00Z"))).toBe("2026-12-31");
    expect(docYear(D("2026-12-31T22:30:00Z"))).toBe(2027);
  });
});

describe("numérotation", () => {
  it("formate et relit DEV/FAC/CMD", () => {
    expect(formatDocNumber("quote", 2026, 1)).toBe("DEV-2026-0001");
    expect(formatDocNumber("invoice", 2026, 42)).toBe("FAC-2026-0042");
    expect(formatDocNumber("order", 2027, 12345)).toBe("CMD-2027-12345");
    expect(parseDocNumber("FAC-2026-0042")).toEqual({ kind: "invoice", year: 2026, n: 42 });
    expect(parseDocNumber("XXX-2026-0001")).toBeNull();
    expect(() => formatDocNumber("quote", 2026, 0)).toThrow();
  });

  it("détecte les trous et les doublons", () => {
    expect(isGapless(["DEV-2026-0001", "DEV-2026-0002", "DEV-2026-0003"])).toBe(true);
    expect(isGapless(["DEV-2026-0003", "DEV-2026-0001", "DEV-2026-0002"])).toBe(true);
    expect(isGapless(["DEV-2026-0001", "DEV-2026-0003"])).toBe(false);
    expect(isGapless(["DEV-2026-0001", "DEV-2026-0001"])).toBe(false);
    expect(isGapless(["DEV-2026-0002"])).toBe(false);
  });
});

describe("montants en entiers", () => {
  it("convertit sans flottants", () => {
    expect(toMinor(500_000)).toBe(50_000_000);
    expect(toMinor(19.99)).toBe(1999);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(() => toMinor(-1)).toThrow();
    expect(() => toMinor(Number.NaN)).toThrow();
  });

  it("calcule une ligne et arrondit comme la base", () => {
    expect(lineTotal(2, 150_000_000)).toBe(300_000_000);
    expect(lineTotal(1.5, 333)).toBe(500);
    expect(lineTotal(0.01, 150)).toBe(2);
    expect(() => lineTotal(0, 100)).toThrow();
    expect(() => lineTotal(1, 1.5)).toThrow();
  });

  it("calcule l'acompte et le solde sans perdre un centime", () => {
    expect(depositCents(100_000_000, 50)).toBe(50_000_000);
    expect(depositCents(1001, 50)).toBe(501);
    expect(balanceCents(1001, 50) + depositCents(1001, 50)).toBe(1001);
    expect(depositCents(1000, 0)).toBe(0);
    expect(depositCents(1000, 100)).toBe(1000);
    expect(() => depositCents(1000, 101)).toThrow();
  });

  it("formate selon la langue", () => {
    expect(formatMoney(50_000_000, "MGA", "fr")).toBe("500 000 Ar");
    expect(formatMoney(50_000_000, "MGA", "mg")).toBe("500 000 Ar");
    expect(formatMoney(120_050, "EUR", "en")).toContain("1,200.50");
  });
});

const catalog: CatalogService[] = [
  { code: "diagnostic", priceMga: 500_000, deliveryDays: 5, orderable: true, active: true },
  { code: "tableau-de-bord", priceMga: 1_500_000, deliveryDays: 5, orderable: true, active: true },
  { code: "pack-meal", priceMga: 4_000_000, deliveryDays: 5, orderable: false, active: true },
  { code: "long", priceMga: 1_000_000, deliveryDays: 9, orderable: true, active: true },
  { code: "ancien", priceMga: 1_000_000, deliveryDays: 5, orderable: true, active: false },
];

describe("panier : prix recalculés côté serveur", () => {
  it("calcule le total à partir du catalogue seul", () => {
    const r = priceCart([{ code: "diagnostic", qty: 1 }, { code: "tableau-de-bord", qty: 2 }], catalog);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.totalCents).toBe((500_000 + 2 * 1_500_000) * 100);
      expect(r.items.map((i) => i.lotNo)).toEqual([1, 2]);
    }
  });

  it("n'accepte aucun prix ni délai venant du navigateur", () => {
    const tampered = [{ code: "diagnostic", qty: 1, unitCents: 1, deliveryDays: 99 }] as never;
    const r = priceCart(tampered, catalog);
    expect(r.ok && r.items[0].unitCents).toBe(50_000_000);
    expect(r.ok && r.items[0].deliveryDays).toBe(5);
  });

  it("refuse un forfait à délai > 5 jours, un forfait non commandable, inconnu ou inactif", () => {
    expect(priceCart([{ code: "long", qty: 1 }], catalog)).toMatchObject({ ok: false, error: "delivery_days" });
    expect(priceCart([{ code: "pack-meal", qty: 1 }], catalog)).toMatchObject({ ok: false, error: "not_orderable" });
    expect(priceCart([{ code: "nope", qty: 1 }], catalog)).toMatchObject({ ok: false, error: "unknown_service" });
    expect(priceCart([{ code: "ancien", qty: 1 }], catalog)).toMatchObject({ ok: false, error: "unknown_service" });
  });

  it("refuse un panier vide ou des quantités hors limites, fusionne les doublons", () => {
    expect(priceCart([], catalog)).toMatchObject({ ok: false, error: "empty" });
    expect(priceCart([{ code: "diagnostic", qty: 0 }], catalog)).toMatchObject({ ok: false, error: "bad_qty" });
    expect(priceCart([{ code: "diagnostic", qty: 11 }], catalog)).toMatchObject({ ok: false, error: "bad_qty" });
    expect(priceCart([{ code: "diagnostic", qty: 1.5 }], catalog)).toMatchObject({ ok: false, error: "bad_qty" });
    expect(priceCart([{ code: "diagnostic", qty: 6 }, { code: "diagnostic", qty: 6 }], catalog)).toMatchObject({ ok: false, error: "bad_qty" });
    const merged = priceCart([{ code: "diagnostic", qty: 1 }, { code: "diagnostic", qty: 2 }], catalog);
    expect(merged.ok && merged.items).toHaveLength(1);
    expect(merged.ok && merged.items[0].qty).toBe(3);
  });

  it("résume prix, acompte et date limite estimée", () => {
    const r = priceCart([{ code: "diagnostic", qty: 1 }, { code: "tableau-de-bord", qty: 1 }], catalog);
    if (!r.ok) throw new Error("panier invalide");
    const s = summarizeOrder(r.items, 50, D("2026-12-01T00:00:00Z"));
    expect(s.totalCents).toBe(200_000_000);
    expect(s.depositCents).toBe(100_000_000);
    expect(s.balanceCents).toBe(100_000_000);
    expect(s.finalDeadline).toEqual(D("2026-12-11T00:00:00Z"));
  });
});

describe("devis", () => {
  const base = {
    client: { name: "Aina Rakoto", email: "Aina@Example.org", organisation: "", phone: "", country: "Madagascar" },
    currency: "MGA" as const,
    locale: "fr" as const,
    validUntil: "2099-01-01",
    notes: "",
    items: [
      { label: { fr: "Diagnostic", en: "", mg: "" }, qty: 1, unitPrice: 500_000, lotNo: 1, deliveryDays: 5 },
      { label: { fr: "Tableau de bord", en: "", mg: "" }, qty: 2, unitPrice: 1_500_000, lotNo: 2, deliveryDays: 4 },
    ],
  };

  it("valide un brouillon et calcule le total en entiers", () => {
    const r = validateDraft(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.totalCents).toBe(350_000_000);
      expect(r.data.client.email).toBe("aina@example.org");
    }
  });

  it("refuse une ligne à 6 jours avec le code délai", () => {
    const bad = { ...base, items: [{ ...base.items[0], deliveryDays: 6 }] };
    const r = validateDraft(bad);
    expect(r).toEqual({ ok: false, issues: ["delivery_days_exceeds_max"] });
  });

  it("refuse des lots non contigus, une validité passée et un total nul", () => {
    expect(lotsContiguous([{ lotNo: 1 }, { lotNo: 2 }, { lotNo: 2 }])).toBe(true);
    expect(lotsContiguous([{ lotNo: 1 }, { lotNo: 3 }])).toBe(false);
    const gap = validateDraft({ ...base, items: [{ ...base.items[0] }, { ...base.items[1], lotNo: 3 }] });
    expect(gap).toEqual({ ok: false, issues: ["lots_not_contiguous"] });
    const past = validateDraft({ ...base, validUntil: "2020-01-01" });
    expect(past).toEqual({ ok: false, issues: ["validity_in_past"] });
    const zero = validateDraft({ ...base, items: [{ ...base.items[0], unitPrice: 0 }] });
    expect(zero).toEqual({ ok: false, issues: ["total_zero"] });
  });

  it("refuse les entrées mal formées", () => {
    expect(validateDraft({})).toMatchObject({ ok: false });
    expect(validateDraft({ ...base, items: [] })).toMatchObject({ ok: false });
    expect(validateDraft({ ...base, client: { ...base.client, email: "pas-un-email" } })).toMatchObject({ ok: false });
    expect(validateDraft({ ...base, items: [{ ...base.items[0], qty: 1.234 }] })).toMatchObject({ ok: false });
  });

  it("un devis expiré ne peut plus être accepté", () => {
    const now = D("2026-12-10T10:00:00Z");
    expect(effectiveQuoteStatus("envoye", "2026-12-09", now)).toBe("expire");
    expect(effectiveQuoteStatus("envoye", "2026-12-10", now)).toBe("envoye");
    expect(effectiveQuoteStatus("accepte", "2020-01-01", now)).toBe("accepte");
    expect(canAcceptQuote("envoye", "2026-12-09", now)).toBe(false);
    expect(canAcceptQuote("envoye", "2026-12-10", now)).toBe(true);
    expect(canAcceptQuote("brouillon", "2099-01-01", now)).toBe(false);
    expect(canAcceptQuote("refuse", null, now)).toBe(false);
    expect(defaultValidUntil(D("2026-12-10T10:00:00Z"), 15)).toBe("2026-12-25");
  });
});

describe("contrat et signature simple", () => {
  const input = {
    locale: "fr",
    reference: "DEV-2026-0001",
    currency: "MGA" as const,
    client: { name: "Aina", organisation: "", email: "a@b.org", country: "MG" },
    items: [{ label: "Diagnostic", qty: 1, unitCents: 50_000_000, lineCents: 50_000_000, lotNo: 1, deliveryDays: 5 }],
    totalCents: 50_000_000,
    depositPercent: 50,
    depositCents: 25_000_000,
    clauses: [{ title: "Objet", text: "…" }],
    electronicNotice: "Acceptation électronique simple.",
  };

  it("fige la version du gabarit et la règle des 5 jours", () => {
    const b = buildContractBody(input);
    expect(b.version).toContain("TODO_CONTENU");
    expect(b.deliveryMaxDays).toBe(5);
  });

  it("refuse un contrat sans ligne ou avec un lot > 5 jours", () => {
    expect(() => buildContractBody({ ...input, items: [] })).toThrow();
    expect(() => buildContractBody({ ...input, items: [{ ...input.items[0], deliveryDays: 6 }] })).toThrow(RangeError);
  });

  it("exige le nom ET la case", () => {
    expect(canSign({ signerName: "Aina", accepted: true })).toBe(true);
    expect(canSign({ signerName: "Aina", accepted: false })).toBe(false);
    expect(canSign({ signerName: " A ", accepted: true })).toBe(false);
  });
});

describe("commande directe : validation d'entrée", () => {
  const valid = {
    client: { name: "Aina Rakoto", email: "aina@example.org", phone: "", country: "Madagascar" },
    brief: {
      organisation: "Coopérative",
      sector: "agriculture",
      goal: "Mesurer l'effet d'une formation sur les rendements.",
      dataDescription: "Une enquête de 300 ménages au format CSV.",
      dataLink: "",
    },
    locale: "fr",
    idempotencyKey: "a1b2c3d4e5f6a7b8c9d0",
    acceptTerms: true,
    signerName: "Aina Rakoto",
  };

  it("accepte une commande complète", () => {
    expect(orderSubmitSchema.safeParse(valid).success).toBe(true);
  });

  it("exige les CGV, un nom de signataire et une clé d'idempotence", () => {
    expect(orderSubmitSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
    expect(orderSubmitSchema.safeParse({ ...valid, signerName: "" }).success).toBe(false);
    expect(orderSubmitSchema.safeParse({ ...valid, idempotencyKey: "court" }).success).toBe(false);
  });

  it("exige un cadrage utile et un lien sécurisé", () => {
    expect(briefSchema.safeParse({ ...valid.brief, goal: "trop court" }).success).toBe(false);
    expect(briefSchema.safeParse({ ...valid.brief, dataLink: "http://exemple.org/x" }).success).toBe(false);
    expect(briefSchema.safeParse({ ...valid.brief, dataLink: "javascript:alert(1)" }).success).toBe(false);
    expect(briefSchema.safeParse({ ...valid.brief, dataLink: "https://exemple.org/donnees.csv" }).success).toBe(true);
  });
});
