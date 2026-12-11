import { z } from "zod";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { madagascarDate } from "./clock";
import { CURRENCIES, lineTotal, toMinor } from "./money";

export const QUOTE_STATUSES = ["brouillon", "envoye", "accepte", "refuse", "expire"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** Délai de validité par défaut d'un devis envoyé (jours), modifiable à la création. */
export const DEFAULT_QUOTE_VALIDITY_DAYS = 15;

const text = (max: number) => z.string().trim().max(max);

export const labelSchema = z.object({
  fr: z.string().trim().min(1, "required").max(200),
  en: text(200).default(""),
  mg: text(200).default(""),
});

/** Ligne de devis saisie par l'admin : prix en unité principale (Ar ou €), converti en unité mineure à l'enregistrement. */
export const quoteItemSchema = z.object({
  serviceCode: z.string().trim().max(60).nullish(),
  label: labelSchema,
  qty: z
    .number()
    .positive("qty_invalid")
    .max(1000, "qty_invalid")
    .refine((q) => Math.round(q * 100) / 100 === q, "qty_invalid"),
  unitPrice: z.number().min(0, "price_invalid").max(10_000_000_000, "price_invalid"),
  lotNo: z.number().int().min(1, "lot_invalid").max(50, "lot_invalid"),
  // Règle centrale : jamais plus de DELIVERY_MAX_DAYS jours par ligne ou par lot.
  deliveryDays: z
    .number()
    .int("delivery_days_invalid")
    .min(1, "delivery_days_invalid")
    .max(DELIVERY_MAX_DAYS, "delivery_days_exceeds_max"),
});
export type QuoteItemInput = z.infer<typeof quoteItemSchema>;

export const clientInputSchema = z.object({
  name: z.string().trim().min(2, "name_required").max(120),
  organisation: text(160).optional().default(""),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("email_invalid")),
  phone: text(40).optional().default(""),
  country: text(80).optional().default(""),
});
export type ClientInput = z.infer<typeof clientInputSchema>;

export const quoteDraftSchema = z.object({
  leadId: z.uuid().nullish(),
  client: clientInputSchema,
  currency: z.enum(CURRENCIES),
  locale: z.enum(["fr", "en", "mg"]),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date_invalid")
    .nullish(),
  notes: text(2000).default(""),
  items: z.array(quoteItemSchema).min(1, "items_required").max(30, "items_too_many"),
});
export type QuoteDraft = z.infer<typeof quoteDraftSchema>;

/** Les lots sont numérotés 1..N sans trou, pour que l'enchaînement des horloges soit sans ambiguïté. */
export function lotsContiguous(items: { lotNo: number }[]): boolean {
  const lots = [...new Set(items.map((i) => i.lotNo))].sort((a, b) => a - b);
  return lots.every((n, i) => n === i + 1);
}

/** Total d'un devis en unité mineure, calculé à partir des lignes saisies. */
export function draftTotalCents(items: Pick<QuoteItemInput, "qty" | "unitPrice">[]): number {
  return items.reduce((sum, i) => sum + lineTotal(i.qty, toMinor(i.unitPrice)), 0);
}

export type DraftIssue =
  | "delivery_days_exceeds_max"
  | "lots_not_contiguous"
  | "validity_in_past"
  | "total_zero"
  | "invalid";

/** Validation métier complète d'un brouillon. Renvoie des codes stables (traduits par l'interface). */
export function validateDraft(
  input: unknown,
  now: Date = new Date(),
): { ok: true; data: QuoteDraft; totalCents: number } | { ok: false; issues: DraftIssue[] } {
  const parsed = quoteDraftSchema.safeParse(input);
  if (!parsed.success) {
    const issues = new Set<DraftIssue>();
    for (const i of parsed.error.issues) {
      issues.add(i.message === "delivery_days_exceeds_max" ? "delivery_days_exceeds_max" : "invalid");
    }
    return { ok: false, issues: [...issues] };
  }
  const issues: DraftIssue[] = [];
  const d = parsed.data;
  if (!lotsContiguous(d.items)) issues.push("lots_not_contiguous");
  if (d.validUntil && d.validUntil < madagascarDate(now)) issues.push("validity_in_past");
  const totalCents = draftTotalCents(d.items);
  if (totalCents <= 0) issues.push("total_zero");
  return issues.length ? { ok: false, issues } : { ok: true, data: d, totalCents };
}

/** Statut effectif : un devis envoyé dont la date de validité est passée est expiré, même si la base ne l'a pas encore mis à jour. */
export function effectiveQuoteStatus(status: QuoteStatus, validUntil: string | null, now: Date = new Date()): QuoteStatus {
  if (status === "envoye" && validUntil && validUntil < madagascarDate(now)) return "expire";
  return status;
}

export function canAcceptQuote(status: QuoteStatus, validUntil: string | null, now: Date = new Date()): boolean {
  return effectiveQuoteStatus(status, validUntil, now) === "envoye";
}

export function defaultValidUntil(now: Date = new Date(), days = DEFAULT_QUOTE_VALIDITY_DAYS): string {
  return madagascarDate(new Date(now.getTime() + days * 86_400_000));
}

/** Lien public d'un devis : le jeton n'est jamais stocké, seulement son empreinte. */
export function quoteUrl(base: string, locale: string, token: string): string {
  return `${base.replace(/\/$/, "")}/${locale}/devis/${encodeURIComponent(token)}`;
}
