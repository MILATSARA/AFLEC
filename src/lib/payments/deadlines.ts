import { madagascarDate } from "@/lib/commercial/clock";

const DAY_MS = 86_400_000;

/** Nombre de jours entre deux dates AAAA-MM-JJ (b − a). */
export function daysBetweenDates(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/**
 * Jours calendaires restants avant l'échéance, à l'heure de Madagascar (UTC+3). 0 = échéance aujourd'hui,
 * négatif = dépassée. Calculé côté serveur : le navigateur n'a pas à connaître l'heure du client.
 */
export function daysRemaining(due: Date | string, now: Date): number {
  const d = typeof due === "string" ? new Date(due) : due;
  return daysBetweenDates(madagascarDate(now), madagascarDate(d));
}

export type DeadlineAlert = "waiting" | "delivered" | "late" | "j1" | "ok";

/**
 * État d'une échéance : « late » dès que l'instant d'échéance est passé sans livraison, « j1 » quand elle
 * tombe aujourd'hui ou demain (alerte J-1).
 */
export function deadlineAlert(
  lot: { dueAt: Date | string | null; deliveredAt?: Date | string | null },
  now: Date,
): DeadlineAlert {
  if (lot.deliveredAt) return "delivered";
  if (!lot.dueAt) return "waiting";
  const due = typeof lot.dueAt === "string" ? new Date(lot.dueAt) : lot.dueAt;
  if (now.getTime() > due.getTime()) return "late";
  return daysRemaining(due, now) <= 1 ? "j1" : "ok";
}
