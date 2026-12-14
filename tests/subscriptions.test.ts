import { describe, expect, it } from "vitest";
import {
  IllegalTransitionError,
  STATUS_CHANGES,
  SUBSCRIPTION_EVENTS,
  SUBSCRIPTION_STATUSES,
  TRANSITIONS,
  canApply,
  canChangeStatus,
  cancelsImmediately,
  nextStatus,
  reportsAccessible,
} from "@/lib/subscriptions/machine";
import {
  REPORT_DELIVERY_DAYS,
  addDaysToDate,
  addMonths,
  computeMrr,
  grantedStart,
  invoiceIssueDate,
  isInvoiceDue,
  monthlyEquivalentCents,
  overdueDays,
  periodBounds,
  reportAlert,
  reportDueAt,
} from "@/lib/subscriptions/periods";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { madagascarDate } from "@/lib/commercial/clock";

describe("machine à états : transitions", () => {
  it("applique chaque transition légale de la table", () => {
    for (const from of SUBSCRIPTION_STATUSES) {
      for (const [event, to] of Object.entries(TRANSITIONS[from])) {
        expect(nextStatus(from, event as (typeof SUBSCRIPTION_EVENTS)[number])).toBe(to);
      }
    }
  });

  it("rejette toute transition absente de la table (aucune ne passe en silence)", () => {
    let illegal = 0;
    for (const from of SUBSCRIPTION_STATUSES) {
      for (const event of SUBSCRIPTION_EVENTS) {
        if (TRANSITIONS[from][event] !== undefined) continue;
        illegal += 1;
        expect(canApply(from, event)).toBe(false);
        expect(() => nextStatus(from, event)).toThrow(IllegalTransitionError);
      }
    }
    expect(illegal).toBeGreaterThan(20);
  });

  it("une résiliation est définitive : plus aucun événement n'est accepté", () => {
    for (const event of SUBSCRIPTION_EVENTS) expect(canApply("resiliee", event)).toBe(false);
  });

  it("parcours nominal : attente, paiement, retard, impayée, suspension, reprise automatique au paiement", () => {
    let s = nextStatus("en_attente", "payment_confirmed");
    expect(s).toBe("active");
    s = nextStatus(s, "payment_confirmed"); // renouvellement
    expect(s).toBe("active");
    s = nextStatus(s, "overdue_7");
    expect(s).toBe("impayee");
    s = nextStatus(s, "overdue_15");
    expect(s).toBe("suspendue");
    s = nextStatus(s, "payment_confirmed"); // reprise
    expect(s).toBe("active");
  });

  it("la suspension passe obligatoirement par « impayée » (jamais active → suspendue d'un coup)", () => {
    expect(canApply("active", "overdue_15")).toBe(false);
    expect(canChangeStatus("active", "suspendue")).toBe(false);
  });

  it("l'essai non converti ou la première facture jamais payée se terminent par une résiliation", () => {
    expect(nextStatus("essai", "trial_lapsed")).toBe("resiliee");
    expect(nextStatus("en_attente", "abandoned")).toBe("resiliee");
  });

  it("un abonnement actif résilié en cours de période reste actif jusqu'à la fin, puis se résilie", () => {
    expect(canApply("active", "cancel_now")).toBe(false);
    expect(nextStatus("active", "period_ended_cancelled")).toBe("resiliee");
  });

  it("la liste des changements de statut dérive de la table et exclut les retours en arrière interdits", () => {
    expect(canChangeStatus("active", "impayee")).toBe(true);
    expect(canChangeStatus("impayee", "suspendue")).toBe(true);
    expect(canChangeStatus("suspendue", "active")).toBe(true);
    expect(canChangeStatus("resiliee", "active")).toBe(false);
    expect(canChangeStatus("suspendue", "impayee")).toBe(false);
    expect(canChangeStatus("active", "en_attente")).toBe(false);
    expect(canChangeStatus("active", "active")).toBe(true);
    expect(STATUS_CHANGES.length).toBe(11);
  });

  it("gel des rapports seulement pendant la suspension ; résiliation immédiate hors période payée", () => {
    expect(reportsAccessible("suspendue")).toBe(false);
    for (const s of ["en_attente", "essai", "active", "impayee", "resiliee"] as const) expect(reportsAccessible(s)).toBe(true);
    expect(cancelsImmediately("en_attente")).toBe(true);
    expect(cancelsImmediately("impayee")).toBe(true);
    expect(cancelsImmediately("suspendue")).toBe(true);
    expect(cancelsImmediately("active")).toBe(false);
    expect(cancelsImmediately("essai")).toBe(false);
  });
});

describe("périodes et échéances (Indian/Antananarivo, UTC+3)", () => {
  it("ajoute des mois en ramenant le jour à la fin du mois, sans dérive depuis l'ancre", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29"); // bissextile
    expect(addMonths("2027-01-31", 2)).toBe("2027-03-31"); // pas de dérive : calculé depuis l'ancre
    expect(addMonths("2027-11-30", 3)).toBe("2028-02-29");
    expect(addMonths("2027-12-15", 1)).toBe("2028-01-15");
    expect(addMonths("2027-03-15", 12)).toBe("2028-03-15");
    expect(addMonths("2027-03-15", -1)).toBe("2027-02-15");
  });

  it("ajoute des jours à travers les fins de mois et d'année", () => {
    expect(addDaysToDate("2027-12-28", 7)).toBe("2028-01-04");
    expect(addDaysToDate("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("calcule la période n depuis l'ancre selon l'intervalle", () => {
    expect(periodBounds("2027-01-31", 0, "mois")).toEqual({ start: "2027-01-31", end: "2027-02-28" });
    expect(periodBounds("2027-01-31", 1, "mois")).toEqual({ start: "2027-02-28", end: "2027-03-31" });
    expect(periodBounds("2027-01-31", 2, "mois")).toEqual({ start: "2027-03-31", end: "2027-04-30" });
    expect(periodBounds("2027-01-15", 0, "trimestre")).toEqual({ start: "2027-01-15", end: "2027-04-15" });
    expect(periodBounds("2027-01-15", 1, "an")).toEqual({ start: "2028-01-15", end: "2029-01-15" });
    expect(() => periodBounds("2027-01-15", -1, "mois")).toThrow(RangeError);
  });

  it("deux périodes consécutives sont jointives (la fin de l'une est le début de l'autre)", () => {
    for (let n = 0; n < 30; n += 1) {
      expect(periodBounds("2027-01-31", n, "mois").end).toBe(periodBounds("2027-01-31", n + 1, "mois").start);
    }
  });

  it("émet la facture suivante à J−7 de la fin de période", () => {
    expect(invoiceIssueDate("2027-02-28")).toBe("2027-02-21");
    expect(isInvoiceDue("2027-02-28", "2027-02-20")).toBe(false);
    expect(isInvoiceDue("2027-02-28", "2027-02-21")).toBe(true);
    expect(isInvoiceDue("2027-02-28", "2027-03-05")).toBe(true);
    expect(invoiceIssueDate("2027-01-03")).toBe("2026-12-27");
  });

  it("compte les jours de retard à partir de l'échéance", () => {
    expect(overdueDays("2027-03-01", "2027-03-01")).toBe(0);
    expect(overdueDays("2027-03-01", "2027-03-08")).toBe(7);
    expect(overdueDays("2027-03-01", "2027-03-16")).toBe(15);
    expect(overdueDays("2027-03-10", "2027-03-01")).toBe(-9);
  });

  it("la période accordée ne démarre jamais dans le passé", () => {
    expect(grantedStart("2027-03-01", "2027-02-24")).toBe("2027-03-01"); // payée d'avance
    expect(grantedStart("2027-03-01", "2027-03-01")).toBe("2027-03-01");
    expect(grantedStart("2027-03-01", "2027-06-10")).toBe("2027-06-10"); // reprise tardive
  });

  it("l'échéance du rapport est de 5 jours après le début de période ou la confirmation, le plus tardif", () => {
    expect(REPORT_DELIVERY_DAYS).toBe(DELIVERY_MAX_DAYS);
    // Période commencée le 1er mars (minuit à Madagascar = 28 févr. 21:00 UTC), paiement confirmé avant : 5 jours après le début.
    const early = reportDueAt("2027-03-01", new Date("2027-02-20T10:00:00Z"));
    expect(early.toISOString()).toBe("2027-03-05T21:00:00.000Z");
    // Paiement confirmé après le début : l'horloge part de la confirmation.
    const late = reportDueAt("2027-03-01", new Date("2027-03-10T06:00:00Z"));
    expect(late.toISOString()).toBe("2027-03-15T06:00:00.000Z");
  });

  it("alerte de rapport : en retard dès l'échéance dépassée, « bientôt » à J-1", () => {
    const due = new Date("2027-03-05T21:00:00Z"); // 6 mars 00:00 à Madagascar
    expect(reportAlert({ dueAt: due }, new Date("2027-03-02T09:00:00Z"))).toBe("ok");
    expect(reportAlert({ dueAt: due }, new Date("2027-03-05T09:00:00Z"))).toBe("due_soon");
    expect(reportAlert({ dueAt: due }, new Date("2027-03-05T21:00:01Z"))).toBe("late");
    expect(reportAlert({ dueAt: due, deliveredAt: "2027-03-09T00:00:00Z" }, new Date("2027-03-10T00:00:00Z"))).toBe("delivered");
  });

  it("l'heure de Madagascar décale la date calendaire à partir de 21 h UTC", () => {
    expect(madagascarDate(new Date("2027-02-27T20:59:00Z"))).toBe("2027-02-27");
    expect(madagascarDate(new Date("2027-02-27T21:00:00Z"))).toBe("2027-02-28");
  });
});

describe("revenu mensuel récurrent (MRR)", () => {
  const sub = (status: string, priceCents: number, interval: "mois" | "trimestre" | "an" = "mois", currency = "MGA") => ({
    status,
    priceCents,
    interval,
    currency,
  });

  it("convertit en équivalent mensuel", () => {
    expect(monthlyEquivalentCents(15_000_000, "mois")).toBe(15_000_000);
    expect(monthlyEquivalentCents(45_000_000, "trimestre")).toBe(15_000_000);
    expect(monthlyEquivalentCents(180_000_000, "an")).toBe(15_000_000);
    expect(monthlyEquivalentCents(100, "trimestre")).toBe(33);
  });

  it("ne compte que les abonnements actifs ; l'impayé est isolé comme revenu à risque", () => {
    const mrr = computeMrr([
      sub("active", 15_000_000),
      sub("active", 45_000_000, "trimestre"),
      sub("impayee", 15_000_000),
      sub("suspendue", 15_000_000),
      sub("en_attente", 15_000_000),
      sub("essai", 15_000_000),
      sub("resiliee", 15_000_000),
    ]);
    expect(mrr).toEqual({ activeCents: 30_000_000, atRiskCents: 15_000_000, activeCount: 2, atRiskCount: 1, suspendedCount: 1 });
  });

  it("n'additionne jamais deux devises", () => {
    expect(computeMrr([sub("active", 15_000_000), sub("active", 9_900, "mois", "EUR")]).activeCents).toBe(15_000_000);
  });

  it("vaut zéro sans abonné", () => {
    expect(computeMrr([])).toEqual({ activeCents: 0, atRiskCents: 0, activeCount: 0, atRiskCount: 0, suspendedCount: 0 });
  });
});
