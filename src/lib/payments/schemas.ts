import { z } from "zod";
import type { Currency } from "@/lib/commercial/money";
import { MOBILE_OPERATORS } from "./config";

/** Déclaration d'un paiement manuel : les messages d'erreur sont des clés de `payment.errors.*`. */
export const declarePaymentSchema = z
  .object({
    provider: z.enum(["manual_mobile_money", "bank_transfer"], { error: "provider" }),
    operator: z.enum(MOBILE_OPERATORS).optional(),
    reference: z
      .string()
      .trim()
      .min(3, "reference_short")
      .max(80, "reference_long")
      .regex(/^[\p{L}\p{N} ._\-/]+$/u, "reference_chars"),
    note: z.string().trim().max(1000, "note_long").optional(),
  })
  .superRefine((v, ctx) => {
    if (v.provider === "manual_mobile_money" && !v.operator) {
      ctx.addIssue({ code: "custom", path: ["operator"], message: "operator" });
    }
  });

export type DeclarePaymentInput = z.infer<typeof declarePaymentSchema>;

/**
 * Montant saisi (unités principales) vers l'unité mineure. Ariary : entier ; euro : deux décimales au plus.
 * Renvoie null si la saisie n'est pas un montant positif valide.
 */
export function parseAmountInput(input: string, currency: Currency): number | null {
  const cleaned = input.replace(/[\s  ]/g, "").replace(",", ".");
  const pattern = currency === "MGA" ? /^\d{1,12}$/ : /^\d{1,10}(\.\d{1,2})?$/;
  if (!pattern.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
