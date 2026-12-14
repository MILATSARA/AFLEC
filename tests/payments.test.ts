import { describe, expect, it, vi } from "vitest";
import {
  availableMethods,
  parseBankDetails,
  parseMobileMoneyAccounts,
  parsePaymentSettings,
  parseProviderFlags,
  DEFAULT_PROVIDER_FLAGS,
} from "@/lib/payments/config";
import { hmacHex, verifyHmac } from "@/lib/payments/signature";
import { checkProof, sniffProof, PROOF_MAX_BYTES } from "@/lib/payments/proof";
import { declarePaymentSchema, parseAmountInput } from "@/lib/payments/schemas";
import { daysRemaining, deadlineAlert } from "@/lib/payments/deadlines";
import { reminderLevel } from "@/lib/payments/reminders";
import { getProvider, ProviderNotConfiguredError, webhookSecretEnv } from "@/lib/payments/provider";
import { processWebhook, type PaymentRef, type WebhookOutcome, type WebhookStore } from "@/lib/payments/webhook";
import { clockStart, dueAt, estimateDeadlines, scheduleLots } from "@/lib/commercial/clock";
import {
  invoiceReminderMail,
  loginLinkMail,
  lotDeliveredMail,
  newMessageMail,
  paymentConfirmedMail,
  paymentRejectedMail,
  projectStartedMail,
} from "@/lib/resend/templates-portal";
import { uuidFrom } from "@/lib/notify";
import { parseOtpType } from "@/lib/portal/otp";

const LOCALES = ["fr", "en", "mg"] as const;

describe("réglages de paiement", () => {
  it("le mobile money manuel est le seul moyen actif par défaut", () => {
    expect(DEFAULT_PROVIDER_FLAGS).toEqual({
      manual_mobile_money: true,
      bank_transfer: false,
      mvola_api: false,
      orange_money_web: false,
      card_international: false,
    });
    expect(parseProviderFlags(undefined)).toEqual(DEFAULT_PROVIDER_FLAGS);
    expect(parseProviderFlags({ mvola_api: "oui", bank_transfer: true })).toMatchObject({ mvola_api: false, bank_transfer: true });
  });

  it("ne garde que des comptes mobile money complets et connus", () => {
    const accounts = parseMobileMoneyAccounts([
      { operator: "mvola", number: "034 00 000 00", holder: "Bénéficiaire" },
      { operator: "inconnu", number: "1", holder: "x" },
      { operator: "orange_money", number: "", holder: "Sans numéro" },
      "n'importe quoi",
    ]);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].operator).toBe("mvola");
    expect(parseMobileMoneyAccounts("x")).toEqual([]);
  });

  it("des coordonnées bancaires exigent un titulaire et un compte", () => {
    expect(parseBankDetails({})).toBeNull();
    expect(parseBankDetails({ accountHolder: "AFLEC" })).toBeNull();
    expect(parseBankDetails({ accountHolder: "AFLEC", iban: "XX00 0000" })).not.toBeNull();
  });

  it("un moyen manuel n'est proposé que si ses coordonnées sont saisies (jamais de numéro en dur)", () => {
    const empty = parsePaymentSettings([]);
    expect(availableMethods(empty)).toEqual({ mobileMoney: false, bank: false });
    const ready = parsePaymentSettings([
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000", holder: "Test" }] },
      { key: "payment_providers", value: { manual_mobile_money: true, bank_transfer: true } },
      { key: "bankDetails", value: { accountHolder: "Test", accountNumber: "123" } },
    ]);
    expect(availableMethods(ready)).toEqual({ mobileMoney: true, bank: true });
    const off = parsePaymentSettings([
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000", holder: "Test" }] },
      { key: "payment_providers", value: { manual_mobile_money: false } },
    ]);
    expect(availableMethods(off).mobileMoney).toBe(false);
  });
});

describe("signature des rappels", () => {
  const body = JSON.stringify({ event_id: "e1", provider_ref: "REF-1", status: "confirme" });
  const secret = "secret-de-test";

  it("accepte la bonne signature, avec ou sans préfixe sha256=", () => {
    const sig = hmacHex(secret, body);
    expect(verifyHmac(secret, body, sig)).toBe(true);
    expect(verifyHmac(secret, body, `sha256=${sig.toUpperCase()}`)).toBe(true);
  });

  it("refuse une signature fausse, absente, tronquée ou un corps modifié", () => {
    const sig = hmacHex(secret, body);
    expect(verifyHmac(secret, body, sig.replace(/.$/, sig.endsWith("0") ? "1" : "0"))).toBe(false);
    expect(verifyHmac(secret, body, null)).toBe(false);
    expect(verifyHmac(secret, body, "")).toBe(false);
    expect(verifyHmac(secret, body, sig.slice(0, 10))).toBe(false);
    expect(verifyHmac(secret, body, "z".repeat(sig.length))).toBe(false);
    expect(verifyHmac(secret, body + " ", sig)).toBe(false);
    expect(verifyHmac("autre-secret", body, sig)).toBe(false);
  });

  it("sans secret configuré, tout est refusé (on échoue du côté fermé)", () => {
    expect(verifyHmac(undefined, body, hmacHex("", body))).toBe(false);
    expect(verifyHmac("", body, hmacHex("", body))).toBe(false);
  });
});

describe("fournisseurs", () => {
  it("les squelettes en ligne ne créent aucun paiement et le disent", async () => {
    for (const id of ["mvola_api", "orange_money_web", "card_international"] as const) {
      const p = getProvider(id);
      expect(p.implemented).toBe(false);
      expect(p.kind).toBe("online");
      await expect(
        p.createCheckout({ invoiceId: "i", invoiceNumber: "FAC-1", amountCents: 1, currency: "MGA", locale: "fr", returnUrl: "", payer: { name: "", email: "" } }),
      ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
      await expect(p.getStatus("X")).rejects.toBeInstanceOf(ProviderNotConfiguredError);
    }
  });

  it("les moyens manuels donnent la facture comme référence et n'ont pas de rappel", async () => {
    const p = getProvider("bank_transfer");
    expect(p.kind).toBe("manual");
    expect(p.implemented).toBe(true);
    const r = await p.createCheckout({ invoiceId: "i", invoiceNumber: "FAC-2026-0001", amountCents: 1, currency: "MGA", locale: "fr", returnUrl: "", payer: { name: "", email: "" } });
    expect(r).toEqual({ kind: "instructions", reference: "FAC-2026-0001" });
    expect(await p.getStatus("x")).toBeNull();
    expect(p.verifyWebhook("{}", () => null, "s").ok).toBe(false);
  });

  it("le secret de signature vient d'une variable d'environnement nommée par fournisseur", () => {
    expect(webhookSecretEnv("mvola_api")).toBe("PAYMENT_WEBHOOK_SECRET_MVOLA_API");
  });
});

/** Magasin en mémoire : trace chaque effet pour vérifier idempotence et ordre. */
function fakeStore(payment: PaymentRef | null) {
  const events = new Map<string, WebhookOutcome>();
  const calls: string[] = [];
  const store: WebhookStore = {
    async recordEvent(provider, eventId) {
      const key = `${provider}:${eventId}`;
      const prev = events.get(key);
      if (prev && prev !== "received" && prev !== "failed") return "duplicate";
      events.set(key, "received");
      calls.push("record");
      return "new";
    },
    async findPayment() {
      return payment;
    },
    async flagForReview(id) {
      calls.push(`review:${id}`);
    },
    async confirm(id) {
      calls.push(`confirm:${id}`);
    },
    async reject(id) {
      calls.push(`reject:${id}`);
    },
    async setOutcome(provider, eventId, outcome) {
      events.set(`${provider}:${eventId}`, outcome);
    },
  };
  return { store, calls, events };
}

describe("traitement d'un webhook", () => {
  const secret = "whsec-test";
  const flags = { ...DEFAULT_PROVIDER_FLAGS, mvola_api: true };
  const pay: PaymentRef = { id: "pay-1", status: "en_attente", amount_cents: 5_000_000, currency: "MGA" };
  const body = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ event_id: "evt-1", provider_ref: "ref-123", status: "confirme", amount_cents: 5_000_000, currency: "MGA", ...over });
  const header = (raw: string, s = secret) => (name: string) => (name === "x-aflec-signature" ? hmacHex(s, raw) : null);

  it("rejette une signature invalide sans rien écrire", async () => {
    const { store, calls } = fakeStore(pay);
    const raw = body();
    const r = await processWebhook(store, flags, "mvola_api", raw, header(raw, "mauvais-secret"), secret);
    expect(r.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("rejette l'absence de signature et un corps modifié après signature", async () => {
    const { store, calls } = fakeStore(pay);
    const raw = body();
    expect((await processWebhook(store, flags, "mvola_api", raw, () => null, secret)).status).toBe(401);
    const signed = header(raw);
    expect((await processWebhook(store, flags, "mvola_api", body({ amount_cents: 1 }), signed, secret)).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("répond 503 sans secret configuré, 404 si le fournisseur est désactivé, manuel ou inconnu", async () => {
    const { store, calls } = fakeStore(pay);
    const raw = body();
    expect((await processWebhook(store, flags, "mvola_api", raw, header(raw), undefined)).status).toBe(503);
    expect((await processWebhook(store, DEFAULT_PROVIDER_FLAGS, "mvola_api", raw, header(raw), secret)).status).toBe(404);
    expect((await processWebhook(store, flags, "bank_transfer", raw, header(raw), secret)).status).toBe(404);
    expect((await processWebhook(store, flags, "inconnu", raw, header(raw), secret)).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("refuse un corps mal formé même correctement signé", async () => {
    const { store } = fakeStore(pay);
    const raw = "pas du json";
    expect((await processWebhook(store, flags, "mvola_api", raw, header(raw), secret)).status).toBe(400);
    const incomplete = JSON.stringify({ event_id: "e" });
    expect((await processWebhook(store, flags, "mvola_api", incomplete, header(incomplete), secret)).status).toBe(400);
  });

  it("confirme une fois, puis ignore le rejeu du même event_id (idempotence)", async () => {
    const { store, calls } = fakeStore(pay);
    const raw = body();
    const first = await processWebhook(store, flags, "mvola_api", raw, header(raw), secret);
    expect(first.status).toBe(200);
    expect(first.changed).toEqual({ paymentId: "pay-1", to: "confirme" });
    const replay = await processWebhook(store, flags, "mvola_api", raw, header(raw), secret);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ duplicate: true });
    expect(replay.changed).toBeUndefined();
    expect(calls.filter((c) => c.startsWith("confirm"))).toEqual(["confirm:pay-1"]);
  });

  it("un autre event_id est un autre événement", async () => {
    const { store, calls } = fakeStore(pay);
    const a = body({ event_id: "evt-A" });
    const b = body({ event_id: "evt-B" });
    await processWebhook(store, flags, "mvola_api", a, header(a), secret);
    await processWebhook(store, flags, "mvola_api", b, header(b), secret);
    expect(calls.filter((c) => c.startsWith("confirm"))).toHaveLength(2);
  });

  it("ne confirme pas un montant ou une devise différents de ceux attendus : un humain tranche", async () => {
    const { store, calls } = fakeStore(pay);
    const wrongAmount = body({ event_id: "e-amount", amount_cents: 100 });
    expect((await processWebhook(store, flags, "mvola_api", wrongAmount, header(wrongAmount), secret)).body).toEqual({ outcome: "mismatch" });
    const wrongCurrency = body({ event_id: "e-cur", currency: "EUR" });
    expect((await processWebhook(store, flags, "mvola_api", wrongCurrency, header(wrongCurrency), secret)).body).toEqual({ outcome: "mismatch" });
    expect(calls.filter((c) => c.startsWith("confirm"))).toEqual([]);
    expect(calls.filter((c) => c.startsWith("review"))).toHaveLength(2);
  });

  it("un paiement inconnu est journalisé sans effet (202)", async () => {
    const { store, calls, events } = fakeStore(null);
    const raw = body();
    const r = await processWebhook(store, flags, "mvola_api", raw, header(raw), secret);
    expect(r.status).toBe(202);
    expect(events.get("mvola_api:evt-1")).toBe("unmatched");
    expect(calls).toEqual(["record"]);
  });

  it("transmet un rejet, ignore un simple « en attente »", async () => {
    const { store, calls } = fakeStore(pay);
    const rej = body({ event_id: "e-rej", status: "rejete" });
    expect((await processWebhook(store, flags, "mvola_api", rej, header(rej), secret)).changed).toEqual({ paymentId: "pay-1", to: "rejete" });
    const wait = body({ event_id: "e-wait", status: "en_attente" });
    expect((await processWebhook(store, flags, "mvola_api", wait, header(wait), secret)).body).toEqual({ outcome: "ignored" });
    expect(calls).toContain("reject:pay-1");
  });

  it("un échec de traitement répond 500 et l'événement pourra être rejoué", async () => {
    const { store, events } = fakeStore(pay);
    vi.spyOn(store, "confirm").mockRejectedValueOnce(new Error("base indisponible"));
    const raw = body();
    expect((await processWebhook(store, flags, "mvola_api", raw, header(raw), secret)).status).toBe(500);
    expect(events.get("mvola_api:evt-1")).toBe("failed");
    expect((await processWebhook(store, flags, "mvola_api", raw, header(raw), secret)).status).toBe(200);
  });
});

describe("pièce jointe d'un paiement", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0]);
  const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1]);

  it("reconnaît le format sur le contenu", () => {
    expect(sniffProof(png)?.ext).toBe("png");
    expect(sniffProof(jpg)?.ext).toBe("jpg");
    expect(sniffProof(pdf)?.mime).toBe("application/pdf");
    expect(sniffProof(webp)?.ext).toBe("webp");
  });

  it("refuse un exécutable ou un script déguisé en image, un fichier vide ou trop lourd", () => {
    const exe = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff]);
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    expect(checkProof(exe)).toEqual({ ok: false, code: "proof_type" });
    expect(checkProof(html)).toEqual({ ok: false, code: "proof_type" });
    expect(checkProof(new Uint8Array(0))).toEqual({ ok: false, code: "proof_empty" });
    expect(checkProof(new Uint8Array(PROOF_MAX_BYTES + 1))).toEqual({ ok: false, code: "proof_big" });
    expect(checkProof(png).ok).toBe(true);
  });
});

describe("déclaration d'un paiement", () => {
  it("exige l'opérateur pour le mobile money et une référence lisible", () => {
    const ok = declarePaymentSchema.safeParse({ provider: "manual_mobile_money", operator: "mvola", reference: "MP240101.1234.A12" });
    expect(ok.success).toBe(true);
    const noOp = declarePaymentSchema.safeParse({ provider: "manual_mobile_money", reference: "MP240101" });
    expect(noOp.success).toBe(false);
    expect(declarePaymentSchema.safeParse({ provider: "bank_transfer", reference: "VIR 2026/0042" }).success).toBe(true);
    for (const reference of ["ab", "x".repeat(81), "<script>", "ref;drop"]) {
      expect(declarePaymentSchema.safeParse({ provider: "bank_transfer", reference }).success).toBe(false);
    }
    expect(declarePaymentSchema.safeParse({ provider: "mvola_api", reference: "ABC123" }).success).toBe(false);
  });

  it("convertit les montants saisis en unités mineures sans flottant", () => {
    expect(parseAmountInput("250000", "MGA")).toBe(25_000_000);
    expect(parseAmountInput("250 000", "MGA")).toBe(25_000_000);
    expect(parseAmountInput("250 000", "MGA")).toBe(25_000_000);
    expect(parseAmountInput("120,50", "EUR")).toBe(12_050);
    expect(parseAmountInput("0.1", "EUR")).toBe(10);
    expect(parseAmountInput("250000,5", "MGA")).toBeNull();
    for (const bad of ["", "0", "-5", "abc", "1e9", "12.345", "9".repeat(20)]) {
      expect(parseAmountInput(bad, "EUR")).toBeNull();
    }
  });
});

describe("échéances (Indian/Antananarivo, UTC+3)", () => {
  it("compte les jours calendaires à l'heure de Madagascar", () => {
    // 21:30 UTC le 10 = 00:30 le 11 à Madagascar
    const now = new Date("2026-03-10T21:30:00Z");
    expect(daysRemaining(new Date("2026-03-11T10:00:00Z"), now)).toBe(0);
    expect(daysRemaining(new Date("2026-03-12T10:00:00Z"), now)).toBe(1);
    expect(daysRemaining(new Date("2026-03-10T10:00:00Z"), now)).toBe(-1);
  });

  it("classe une échéance : livré, en retard, J-1, à venir, non démarrée", () => {
    const now = new Date("2026-03-10T09:00:00Z");
    const at = (iso: string | null, delivered?: string) => deadlineAlert({ dueAt: iso, deliveredAt: delivered ?? null }, now);
    expect(at("2026-03-09T09:00:00Z", "2026-03-09T08:00:00Z")).toBe("delivered");
    expect(at("2026-03-10T08:59:59Z")).toBe("late");
    expect(at("2026-03-10T15:00:00Z")).toBe("j1");
    expect(at("2026-03-11T15:00:00Z")).toBe("j1");
    expect(at("2026-03-12T15:00:00Z")).toBe("ok");
    expect(at(null)).toBe("waiting");
  });

  it("calcule les dates du projet : horloge au plus tard des deux dates, lots enchaînés, jamais plus de 5 jours", () => {
    const signed = new Date("2026-03-01T08:00:00Z");
    const deposit = new Date("2026-03-03T10:00:00Z");
    const start = clockStart(signed, deposit)!;
    expect(start.toISOString()).toBe("2026-03-03T10:00:00.000Z");
    expect(clockStart(signed, null)).toBeNull();
    expect(dueAt(start, 5).toISOString()).toBe("2026-03-08T10:00:00.000Z");
    expect(() => dueAt(start, 6)).toThrow();
    const estimates = estimateDeadlines(start, [{ deliveryDays: 5 }, { deliveryDays: 3 }]);
    expect(estimates.map((d) => d.toISOString())).toEqual(["2026-03-08T10:00:00.000Z", "2026-03-11T10:00:00.000Z"]);
    const schedule = scheduleLots(
      [{ lotNo: 1, deliveryDays: 5, deliveredAt: new Date("2026-03-06T10:00:00Z") }, { lotNo: 2, deliveryDays: 5 }],
      start,
      new Date("2026-03-07T10:00:00Z"),
    );
    expect(schedule[1].startAt?.toISOString()).toBe("2026-03-06T10:00:00.000Z");
    expect(schedule[1].dueAt?.toISOString()).toBe("2026-03-11T10:00:00.000Z");
  });
});

describe("rappels de facture", () => {
  const now = new Date("2026-03-20T09:00:00Z");
  it("trois niveaux après l'échéance, aucun avant", () => {
    expect(reminderLevel(null, now)).toBe(0);
    expect(reminderLevel("2026-03-21", now)).toBe(0);
    expect(reminderLevel("2026-03-20", now)).toBe(0);
    expect(reminderLevel("2026-03-19", now)).toBe(1);
    expect(reminderLevel("2026-03-14", now)).toBe(1);
    expect(reminderLevel("2026-03-13", now)).toBe(2);
    expect(reminderLevel("2026-03-06", now)).toBe(2);
    expect(reminderLevel("2026-03-05", now)).toBe(3);
    expect(reminderLevel("2025-01-01", now)).toBe(3);
  });

  it("le jour change à minuit à Madagascar, pas à minuit UTC", () => {
    // 21:30 UTC le 19 = 00:30 le 20 à Madagascar : la facture échue le 19 a un jour de retard
    expect(reminderLevel("2026-03-19", new Date("2026-03-19T21:30:00Z"))).toBe(1);
    expect(reminderLevel("2026-03-19", new Date("2026-03-19T20:30:00Z"))).toBe(0);
  });
});

describe("gabarits de l'espace client", () => {
  const base = { name: "Client", url: "https://aflec.example/fr/espace" };

  it("chaque message existe dans les trois langues, avec son lien et sans variable oubliée", () => {
    for (const locale of LOCALES) {
      const mails = [
        loginLinkMail(locale, base.url),
        projectStartedMail(locale, { ...base, reference: "CMD-2026-0001", lots: [{ no: 1, due: "8 mars 2026", days: 5 }, { no: 2, due: null, days: 3 }] }),
        lotDeliveredMail(locale, { ...base, reference: "CMD-2026-0001", lotNo: 1, lotTitle: "Diagnostic", revision: 0 }),
        lotDeliveredMail(locale, { ...base, reference: "CMD-2026-0001", lotNo: 1, lotTitle: "Diagnostic", revision: 1 }),
        paymentConfirmedMail(locale, { ...base, number: "FAC-2026-0001", amount: "100 Ar", remaining: null }),
        paymentConfirmedMail(locale, { ...base, number: "FAC-2026-0001", amount: "100 Ar", remaining: "50 Ar" }),
        paymentRejectedMail(locale, { ...base, number: "FAC-2026-0001", reason: "montant non reçu" }),
        newMessageMail(locale, "Client", base.url),
        ...([1, 2, 3] as const).map((l) => invoiceReminderMail(locale, l, { ...base, number: "FAC-2026-0001", amount: "100 Ar", dueDate: "1 mars 2026" })),
      ];
      for (const m of mails) {
        expect(m.subject.length).toBeGreaterThan(3);
        expect(m.html).toContain("https://aflec.example/fr/espace");
        expect(m.text).toContain("https://aflec.example/fr/espace");
        for (const part of [m.subject, m.html, m.text]) expect(part).not.toMatch(/undefined|\{[a-z]+\}|NaN/);
      }
    }
  });

  it("les trois rappels sont distincts et le dernier reste courtois (aucune menace)", () => {
    for (const locale of LOCALES) {
      const data = { ...base, number: "FAC-1", amount: "1 Ar", dueDate: "demain" };
      const subjects = ([1, 2, 3] as const).map((l) => invoiceReminderMail(locale, l, data).subject);
      expect(new Set(subjects).size).toBe(3);
    }
    const last = invoiceReminderMail("fr", 3, { ...base, number: "FAC-1", amount: "1 Ar", dueDate: "demain" }).text;
    expect(last).toContain("amiable");
    expect(last.toLowerCase()).not.toMatch(/huissier|poursuite|tribunal|pénalité/);
  });

  it("échappe le HTML venant d'un client", () => {
    const m = paymentRejectedMail("fr", { ...base, number: "F", reason: "<img src=x onerror=alert(1)>" });
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img");
  });

  it("le démarrage du projet donne chaque échéance, dont la formule des lots suivants", () => {
    const m = projectStartedMail("fr", { ...base, reference: "CMD-1", lots: [{ no: 1, due: "8 mars 2026", days: 5 }, { no: 2, due: null, days: 4 }] });
    expect(m.text).toContain("Lot 1 : au plus tard le 8 mars 2026");
    expect(m.text).toContain("Lot 2 : 4 jours au plus après la livraison du lot précédent");
  });
});

describe("identifiant déterministe", () => {
  it("donne le même UUID pour la même graine, et un autre pour une autre", () => {
    expect(uuidFrom("digest:2026-03-10")).toBe(uuidFrom("digest:2026-03-10"));
    expect(uuidFrom("digest:2026-03-10")).not.toBe(uuidFrom("digest:2026-03-11"));
    expect(uuidFrom("x")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});

describe("type de lien de connexion", () => {
  it("un compte neuf reçoit un lien « signup », sinon « magiclink » ; toute autre valeur est ramenée à « magiclink »", () => {
    expect(parseOtpType("signup")).toBe("signup");
    expect(parseOtpType("magiclink")).toBe("magiclink");
    for (const v of [undefined, null, "", "recovery", "email_change", "SIGNUP", "signup ", 1, {}]) expect(parseOtpType(v)).toBe("magiclink");
  });
});
