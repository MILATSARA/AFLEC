import { z } from "zod";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { estimateDeadlines, isValidDeliveryDays } from "./clock";
import { depositCents } from "./money";

/** Acompte par défaut (modifiable dans site_settings.depositPercent). */
export const DEFAULT_DEPOSIT_PERCENT = 50;
export const CART_MAX_QTY = 10;
export const CART_MAX_LINES = 8;

export interface CatalogService {
  code: string;
  priceMga: number | null;
  deliveryDays: number;
  orderable: boolean;
  active: boolean;
}

export interface CartLine {
  code: string;
  qty: number;
}

export interface PricedLine {
  code: string;
  qty: number;
  unitCents: number;
  lineCents: number;
  deliveryDays: number;
  /** Chaque article commandé est un lot avec son propre délai. */
  lotNo: number;
}

export type CartError = "empty" | "too_many_lines" | "bad_qty" | "unknown_service" | "not_orderable" | "delivery_days";

/**
 * Prix recalculés côté serveur à partir du catalogue : le prix, le délai et la quantité envoyés par le
 * navigateur ne sont jamais crus. Les doublons sont fusionnés.
 */
export function priceCart(
  lines: CartLine[],
  catalog: CatalogService[],
): { ok: true; items: PricedLine[]; totalCents: number } | { ok: false; error: CartError; code?: string } {
  const merged = new Map<string, number>();
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > CART_MAX_QTY) return { ok: false, error: "bad_qty", code: l.code };
    merged.set(l.code, (merged.get(l.code) ?? 0) + l.qty);
  }
  if (merged.size === 0) return { ok: false, error: "empty" };
  if (merged.size > CART_MAX_LINES) return { ok: false, error: "too_many_lines" };

  const items: PricedLine[] = [];
  let lotNo = 0;
  for (const [code, qty] of merged) {
    if (qty > CART_MAX_QTY) return { ok: false, error: "bad_qty", code };
    const s = catalog.find((c) => c.code === code);
    if (!s || !s.active) return { ok: false, error: "unknown_service", code };
    if (!s.orderable || s.priceMga === null || s.priceMga < 0) return { ok: false, error: "not_orderable", code };
    // Refus d'un forfait à délai > 5 jours : il se vend par lots, jamais avec un délai plus long.
    if (!isValidDeliveryDays(s.deliveryDays)) return { ok: false, error: "delivery_days", code };
    lotNo += 1;
    const unitCents = s.priceMga * 100;
    items.push({ code, qty, unitCents, lineCents: unitCents * qty, deliveryDays: s.deliveryDays, lotNo });
  }
  return { ok: true, items, totalCents: items.reduce((s, i) => s + i.lineCents, 0) };
}

export interface OrderSummary {
  totalCents: number;
  depositPercent: number;
  depositCents: number;
  balanceCents: number;
  /** Date limite estimée de chaque lot si l'acompte est reçu à `startedAt`. */
  deadlines: Date[];
  /** Fin estimée du dernier lot. */
  finalDeadline: Date;
}

export function summarizeOrder(items: PricedLine[], depositPercent: number, startedAt: Date): OrderSummary {
  const totalCents = items.reduce((s, i) => s + i.lineCents, 0);
  const deposit = depositCents(totalCents, depositPercent);
  const deadlines = estimateDeadlines(startedAt, items);
  return {
    totalCents,
    depositPercent,
    depositCents: deposit,
    balanceCents: totalCents - deposit,
    deadlines,
    finalDeadline: deadlines[deadlines.length - 1],
  };
}

/** Plafond de la durée totale annoncée : un lot par article, chacun <= DELIVERY_MAX_DAYS. */
export const MAX_TOTAL_DAYS = DELIVERY_MAX_DAYS * CART_MAX_LINES;

export const SECTORS = ["agriculture", "peche", "elevage", "environnement", "autre"] as const;

const text = (max: number) => z.string().trim().max(max);

/** Formulaire de cadrage : les informations qui rendent le délai de 5 jours tenable. */
export const briefSchema = z.object({
  organisation: text(160).default(""),
  sector: z.enum(SECTORS),
  goal: z.string().trim().min(20, "goal_short").max(2000),
  dataDescription: z.string().trim().min(10, "data_short").max(2000),
  dataLink: text(500)
    .default("")
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "link_invalid"),
});
export type Brief = z.infer<typeof briefSchema>;

export const orderClientSchema = z.object({
  name: z.string().trim().min(2, "name_required").max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("email_invalid")),
  phone: text(40).default(""),
  country: text(80).default(""),
});

export const orderSubmitSchema = z.object({
  client: orderClientSchema,
  brief: briefSchema,
  locale: z.enum(["fr", "en", "mg"]),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "key_invalid"),
  acceptTerms: z.literal(true, "terms_required"),
  signerName: z.string().trim().min(2, "name_required").max(120),
});
export type OrderSubmit = z.infer<typeof orderSubmitSchema>;

/** Lien public de suivi d'une commande (jeton aléatoire, seule l'empreinte est stockée). */
export function orderUrl(base: string, locale: string, token: string): string {
  return `${base.replace(/\/$/, "")}/${locale}/commande/${encodeURIComponent(token)}`;
}
