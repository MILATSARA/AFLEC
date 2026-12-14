/**
 * Calendrier de l'abonnement. Toutes les dates sont des jours calendaires AAAA-MM-JJ à Madagascar
 * (Indian/Antananarivo, UTC+3, sans heure d'été). Calculs purs ; la base fait les mêmes (voir 0010_subscriptions.sql).
 */
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { madagascarDate } from "@/lib/commercial/clock";
import { daysBetweenDates } from "@/lib/payments/deadlines";
import { REMINDER_AFTER_DAYS } from "@/lib/payments/reminders";

export const PLAN_INTERVALS = ["mois", "trimestre", "an"] as const;
export type PlanInterval = (typeof PLAN_INTERVALS)[number];
export const INTERVAL_MONTHS: Readonly<Record<PlanInterval, number>> = { mois: 1, trimestre: 3, an: 12 };

export function isPlanInterval(v: unknown): v is PlanInterval {
  return typeof v === "string" && (PLAN_INTERVALS as readonly string[]).includes(v);
}

/** La facture de la période suivante part 7 jours avant la fin de la période en cours (J−7). */
export const INVOICE_LEAD_DAYS = 7;
/** Statut « impayée » à J+7 après l'échéance, « suspendue » à J+15 : les seuils des relances de facture. */
export const IMPAYEE_AFTER_DAYS = REMINDER_AFTER_DAYS[1];
export const SUSPEND_AFTER_DAYS = REMINDER_AFTER_DAYS[2];
/** Un rapport est livré dans les 5 jours qui suivent le début de la période (règle commune DELIVERY_MAX_DAYS). */
export const REPORT_DELIVERY_DAYS = DELIVERY_MAX_DAYS;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(date: string): [number, number, number] {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`date invalide : ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Ajoute des jours calendaires à une date AAAA-MM-JJ. */
export function addDaysToDate(date: string, days: number): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Ajoute `months` mois en ramenant le jour à la fin du mois si besoin (31 janvier + 1 mois = 28 ou 29 février),
 * comme `date + interval '1 month'` de PostgreSQL.
 */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = parts(date);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

export interface Period {
  /** Premier jour de la période (inclus). */
  start: string;
  /** Premier jour de la période suivante (la période couvre [start, end[). */
  end: string;
}

/**
 * Période n°`periodNo` (0 = la première) d'un abonnement dont le cycle a été ancré à `anchor`.
 * Toujours calculée depuis l'ancre : une souscription du 31 janvier renouvelle le 28 février puis le 31 mars,
 * sans dérive.
 */
export function periodBounds(anchor: string, periodNo: number, interval: PlanInterval): Period {
  if (!Number.isInteger(periodNo) || periodNo < 0) throw new RangeError("numéro de période invalide");
  const step = INTERVAL_MONTHS[interval];
  return { start: addMonths(anchor, periodNo * step), end: addMonths(anchor, (periodNo + 1) * step) };
}

/** Jour où la facture de la période suivante doit être émise : fin de la période en cours − 7 jours. */
export function invoiceIssueDate(periodEnd: string): string {
  return addDaysToDate(periodEnd, -INVOICE_LEAD_DAYS);
}

/** Vrai quand `today` a atteint la date d'émission de la facture de la période suivante. */
export function isInvoiceDue(periodEnd: string, today: string): boolean {
  return today >= invoiceIssueDate(periodEnd);
}

/** Jours de retard d'une échéance AAAA-MM-JJ (0 ou négatif : pas en retard). */
export function overdueDays(dueDate: string, today: string): number {
  return daysBetweenDates(dueDate, today);
}

/**
 * Début de la période accordée par un paiement : jamais dans le passé. Payée d'avance, la période démarre à sa
 * date prévue ; payée en retard (reprise après suspension), elle démarre le jour du paiement.
 */
export function grantedStart(invoicePeriodStart: string, today: string): string {
  return invoicePeriodStart > today ? invoicePeriodStart : today;
}

/**
 * Échéance de livraison du rapport d'une période : le délai de 5 jours court à partir du dernier des deux
 * instants « la période a commencé » et « le paiement est confirmé » (comme l'horloge des projets).
 */
export function reportDueAt(periodStart: string, confirmedAt: Date): Date {
  const [y, m, d] = parts(periodStart);
  const startMs = Date.UTC(y, m - 1, d) - 3 * 3_600_000; // minuit à Madagascar
  const base = Math.max(startMs, confirmedAt.getTime());
  return new Date(base + REPORT_DELIVERY_DAYS * 86_400_000);
}

export type ReportAlert = "delivered" | "late" | "due_soon" | "ok";

/** État d'un rapport : en retard dès que l'échéance est passée, « bientôt » le dernier jour. */
export function reportAlert(report: { dueAt: Date | string; deliveredAt?: Date | string | null }, now: Date): ReportAlert {
  if (report.deliveredAt) return "delivered";
  const due = typeof report.dueAt === "string" ? new Date(report.dueAt) : report.dueAt;
  if (now.getTime() > due.getTime()) return "late";
  return daysBetweenDates(madagascarDate(now), madagascarDate(due)) <= 1 ? "due_soon" : "ok";
}

/** Prix converti en équivalent mensuel (entier, arrondi au plus proche) pour le calcul du revenu récurrent. */
export function monthlyEquivalentCents(priceCents: number, interval: PlanInterval): number {
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new RangeError("prix invalide");
  return Math.round(priceCents / INTERVAL_MONTHS[interval]);
}

export interface MrrInput {
  status: string;
  priceCents: number;
  interval: PlanInterval;
  currency: string;
}

export interface Mrr {
  /** Revenu mensuel récurrent : abonnements actifs, en équivalent mensuel (Ariary). */
  activeCents: number;
  /** Revenu mensuel encore attendu mais impayé (abonnements « impayée »). */
  atRiskCents: number;
  activeCount: number;
  atRiskCount: number;
  /** Abonnements suspendus : exclus du revenu récurrent. */
  suspendedCount: number;
}

/**
 * MRR en Ariary : seuls les abonnements « active » comptent ; « impayée » est isolé comme revenu à risque ;
 * « en attente », « essai », « suspendue » et « résiliée » n'y entrent pas. Les abonnements en euros sont
 * ignorés ici (le tableau de bord n'additionne jamais deux devises).
 */
export function computeMrr(subs: MrrInput[]): Mrr {
  const out: Mrr = { activeCents: 0, atRiskCents: 0, activeCount: 0, atRiskCount: 0, suspendedCount: 0 };
  for (const s of subs) {
    if (s.status === "suspendue") out.suspendedCount += 1;
    if (s.currency !== "MGA") continue;
    const monthly = monthlyEquivalentCents(s.priceCents, s.interval);
    if (s.status === "active") {
      out.activeCents += monthly;
      out.activeCount += 1;
    } else if (s.status === "impayee") {
      out.atRiskCents += monthly;
      out.atRiskCount += 1;
    }
  }
  return out;
}
