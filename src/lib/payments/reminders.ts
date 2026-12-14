import { madagascarDate } from "@/lib/commercial/clock";
import { daysBetweenDates } from "./deadlines";

/** Rappels de facture impayée : courtois (J+1), ferme (J+7), dernier avis (J+15) après l'échéance. */
export const REMINDER_AFTER_DAYS = [1, 7, 15] as const;
export type ReminderLevel = 0 | 1 | 2 | 3;

/**
 * Niveau de rappel dû à `now` pour une échéance AAAA-MM-JJ (0 = aucun). Si les rappels n'ont pas été lancés
 * depuis longtemps, seul le niveau courant est dû : on n'envoie pas trois messages d'un coup.
 */
export function reminderLevel(dueDate: string | null | undefined, now: Date): ReminderLevel {
  if (!dueDate) return 0;
  const overdue = daysBetweenDates(dueDate, madagascarDate(now));
  if (overdue >= REMINDER_AFTER_DAYS[2]) return 3;
  if (overdue >= REMINDER_AFTER_DAYS[1]) return 2;
  if (overdue >= REMINDER_AFTER_DAYS[0]) return 1;
  return 0;
}
