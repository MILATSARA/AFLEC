import { DELIVERY_MAX_DAYS } from "@/config/site";

/** Erreur claire, sans contournement : aucune ligne ni aucun lot ne dépasse DELIVERY_MAX_DAYS jours. */
export class DeliveryDaysError extends Error {
  readonly code = "delivery_days_exceeds_max";
  constructor(readonly days: number) {
    super(`Un délai de livraison est compris entre 1 et ${DELIVERY_MAX_DAYS} jours (reçu : ${days}).`);
    this.name = "DeliveryDaysError";
  }
}

export function isValidDeliveryDays(days: unknown): days is number {
  return typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= DELIVERY_MAX_DAYS;
}

export function assertDeliveryDays(days: number): number {
  if (!isValidDeliveryDays(days)) throw new DeliveryDaysError(days);
  return days;
}

const DAY_MS = 86_400_000;

/** Jours calendaires (Madagascar n'a pas d'heure d'été : 1 jour = 24 h). */
export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/**
 * Départ de l'horloge : max(signature, acompte reçu). Tant que l'un des deux manque, elle ne démarre pas.
 */
export function clockStart(signedAt: Date | null | undefined, depositReceivedAt: Date | null | undefined): Date | null {
  if (!signedAt || !depositReceivedAt) return null;
  return signedAt.getTime() >= depositReceivedAt.getTime() ? signedAt : depositReceivedAt;
}

/** Échéance d'un lot = départ + délai en jours calendaires. */
export function dueAt(start: Date, deliveryDays: number): Date {
  return addDays(start, assertDeliveryDays(deliveryDays));
}

export interface LotInput {
  lotNo: number;
  deliveryDays: number;
  deliveredAt?: Date | null;
}

export type LotState = "livre" | "en_cours" | "en_retard" | "a_venir";

export interface LotSchedule {
  lotNo: number;
  deliveryDays: number;
  /** Début effectif : horloge pour le lot 1, livraison validée du lot précédent ensuite. */
  startAt: Date | null;
  dueAt: Date | null;
  deliveredAt: Date | null;
  state: LotState;
}

/**
 * Calendrier réel des lots : le lot n démarre à la livraison validée du lot n-1, jamais au-delà
 * de DELIVERY_MAX_DAYS par lot. Un lot dont le précédent n'est pas livré reste « à venir ».
 */
export function scheduleLots(lots: LotInput[], start: Date | null, now: Date = new Date()): LotSchedule[] {
  const sorted = [...lots].sort((a, b) => a.lotNo - b.lotNo);
  const out: LotSchedule[] = [];
  let prevDelivered: Date | null | undefined = start;
  for (const lot of sorted) {
    assertDeliveryDays(lot.deliveryDays);
    const startAt = prevDelivered ?? null;
    const due = startAt ? dueAt(startAt, lot.deliveryDays) : null;
    const delivered = lot.deliveredAt ?? null;
    let state: LotState = "a_venir";
    if (delivered) state = "livre";
    else if (startAt && due) state = now.getTime() > due.getTime() ? "en_retard" : "en_cours";
    out.push({ lotNo: lot.lotNo, deliveryDays: lot.deliveryDays, startAt, dueAt: due, deliveredAt: delivered, state });
    prevDelivered = delivered;
  }
  return out;
}

/**
 * Date limite estimée au plus tard de chaque lot si l'acompte est reçu à `start` et que chaque lot
 * consomme tout son délai (affichée au client avant la commande).
 */
export function estimateDeadlines(start: Date, lots: { deliveryDays: number }[]): Date[] {
  let cursor = start;
  return lots.map((l) => {
    cursor = dueAt(cursor, l.deliveryDays);
    return cursor;
  });
}

/** Date calendaire à Madagascar (UTC+3, sans changement d'heure), format AAAA-MM-JJ. */
export function madagascarDate(now: Date): string {
  return new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Vrai si l'instant ISO est déjà passé (échéance dépassée). Hors composant pour rester pur à l'affichage. */
export function isPastIso(iso: string | null | undefined, now: Date = new Date()): boolean {
  return iso ? Date.parse(iso) < now.getTime() : false;
}
