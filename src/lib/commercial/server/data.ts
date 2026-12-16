import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { hashToken, looksLikeToken } from "@/lib/newsletter";
import { pickLabel } from "@/lib/i18n-server";
import { getSettings } from "@/lib/settings";
import { isLocale, routing, type Locale } from "@/i18n/routing";
import type { ContractBody } from "../contract";
import { isCurrency, type Currency } from "../money";
import type { ContractPdfData, InvoicePdfData, QuotePdfData } from "@/lib/pdf/documents";

export type QuoteRow = Tables<"quotes">;
export type QuoteItemRow = Tables<"quote_items">;
export type ClientRow = Tables<"clients">;
export type ContractRow = Tables<"contracts">;
export type LotRow = Tables<"contract_lots">;
export type InvoiceRow = Tables<"invoices">;
export type OrderRow = Tables<"orders">;

export const toLocale = (v: string | null | undefined): Locale => (isLocale(v) ? v : routing.defaultLocale);
export const toCurrency = (v: string): Currency => (isCurrency(v) ? v : "MGA");

export interface QuoteBundle {
  quote: QuoteRow;
  client: ClientRow;
  items: QuoteItemRow[];
  contract: (ContractRow & { lots: LotRow[] }) | null;
}

export async function getQuoteBundle(id: string): Promise<QuoteBundle | null> {
  const db = createAdminClient();
  const { data: quote } = await db.from("quotes").select("*, client:clients(*)").eq("id", id).maybeSingle();
  if (!quote || !quote.client) return null;
  const { client, ...q } = quote;
  const [{ data: items }, { data: contract }] = await Promise.all([
    db.from("quote_items").select("*").eq("quote_id", id).order("position").order("id"),
    db.from("contracts").select("*, lots:contract_lots(*)").eq("quote_id", id).maybeSingle(),
  ]);
  return {
    quote: q,
    client: client as ClientRow,
    items: items ?? [],
    contract: contract ? { ...contract, lots: [...(contract.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no) } : null,
  };
}

/** Résout un devis à partir du jeton du lien : seule l'empreinte est stockée. */
export async function findQuoteByToken(token: string): Promise<QuoteBundle | null> {
  if (!looksLikeToken(token)) return null;
  const db = createAdminClient();
  await db.rpc("expire_quotes");
  const { data } = await db.from("quotes").select("id").eq("public_token_hash", hashToken(token)).maybeSingle();
  return data ? getQuoteBundle(data.id) : null;
}

export interface OrderBundle {
  order: OrderRow;
  client: ClientRow;
  /** Lignes de forfait (livrées par lots, horloge de 5 jours). */
  items: { code: string; qty: number; unit_price_cents: number; lot_no: number; delivery_days: number; name: Json }[];
  /** Lignes de produit numérique (livrées dès le paiement). */
  products: { slug: string; unit_price_cents: number; title: Json }[];
  contract: (ContractRow & { lots: LotRow[] }) | null;
  invoices: InvoiceRow[];
}

export async function getOrderBundle(id: string): Promise<OrderBundle | null> {
  const db = createAdminClient();
  const { data: order } = await db.from("orders").select("*, client:clients(*)").eq("id", id).maybeSingle();
  if (!order || !order.client) return null;
  const { client, ...o } = order;
  const [{ data: items }, { data: contract }, { data: invoices }] = await Promise.all([
    db.from("order_items").select("*, service:services(code,name), product:products(slug,title)").eq("order_id", id).order("lot_no"),
    db.from("contracts").select("*, lots:contract_lots(*)").eq("order_id", id).maybeSingle(),
    db.from("invoices").select("*").eq("order_id", id).order("created_at"),
  ]);
  return {
    order: o,
    client: client as ClientRow,
    items: (items ?? [])
      .filter((i) => i.service_id !== null)
      .map((i) => ({
        code: i.service?.code ?? "",
        qty: i.qty,
        unit_price_cents: i.unit_price_cents,
        lot_no: i.lot_no,
        delivery_days: i.delivery_days ?? 0,
        name: (i.service?.name ?? {}) as Json,
      })),
    products: (items ?? [])
      .filter((i) => i.product_id !== null)
      .map((i) => ({ slug: i.product?.slug ?? "", unit_price_cents: i.unit_price_cents, title: (i.product?.title ?? {}) as Json })),
    contract: contract ? { ...contract, lots: [...(contract.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no) } : null,
    invoices: invoices ?? [],
  };
}

export async function findOrderByToken(token: string): Promise<OrderBundle | null> {
  if (!looksLikeToken(token)) return null;
  const db = createAdminClient();
  const { data } = await db.from("orders").select("id").eq("public_token_hash", hashToken(token)).maybeSingle();
  return data ? getOrderBundle(data.id) : null;
}

// ---------------------------------------------------------------------------
// Données des PDF
// ---------------------------------------------------------------------------

export async function quotePdfData(id: string): Promise<QuotePdfData | null> {
  const b = await getQuoteBundle(id);
  if (!b) return null;
  const locale = toLocale(b.quote.locale);
  const depositPercent = b.contract?.deposit_percent ?? (await getSettings()).depositPercent;
  const notes = b.quote.notes && typeof b.quote.notes === "object" ? (b.quote.notes as Record<string, unknown>).text : "";
  return {
    locale,
    number: b.quote.number,
    createdAt: b.quote.created_at,
    validUntil: b.quote.valid_until,
    draft: b.quote.status === "brouillon",
    client: { name: b.client.name, organisation: b.client.organisation, email: b.client.email, country: b.client.country },
    currency: toCurrency(b.quote.currency),
    lines: b.items.map((i) => ({
      label: pickLabel(i.label, locale),
      qty: Number(i.qty),
      unitCents: i.unit_price_cents,
      lineCents: Math.round(Number(i.qty) * i.unit_price_cents),
      lotNo: i.lot_no,
      deliveryDays: i.delivery_days,
    })),
    totalCents: b.quote.total_cents,
    depositPercent,
    depositCents: Math.round((b.quote.total_cents * depositPercent) / 100),
    notes: typeof notes === "string" ? notes : "",
  };
}

export async function contractPdfData(contractId: string): Promise<ContractPdfData | null> {
  const db = createAdminClient();
  const { data: c } = await db.from("contracts").select("*").eq("id", contractId).maybeSingle();
  if (!c) return null;
  const body = c.body_snapshot as unknown as ContractBody;
  const signed =
    c.status === "signe" && c.signed_at && c.signer_name && c.signature_hash && c.content_hash
      ? { name: c.signer_name, at: c.signed_at, contentHash: c.content_hash, signatureHash: c.signature_hash }
      : null;
  return { locale: toLocale(body.locale), body, signed, contentHash: c.content_hash };
}

export async function invoicePdfData(invoiceId: string): Promise<InvoicePdfData | null> {
  const db = createAdminClient();
  const { data: inv } = await db
    .from("invoices")
    .select("*, client:clients(*), lines:invoice_lines(*), contract:contracts(body_snapshot, quote:quotes(number), order:orders(number)), order:orders(number, locale), subscription:subscriptions(number, locale)")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!inv || !inv.client) return null;
  const body = (inv.contract?.body_snapshot ?? null) as unknown as ContractBody | null;
  const locale = toLocale(body?.locale ?? inv.subscription?.locale ?? inv.order?.locale);
  const reference = inv.contract?.quote?.number ?? inv.contract?.order?.number ?? inv.order?.number ?? inv.subscription?.number ?? null;
  const lines = [...(inv.lines ?? [])].sort((a, b) => a.position - b.position);
  return {
    locale,
    number: inv.number,
    kind: inv.kind as InvoicePdfData["kind"],
    issuedAt: inv.issued_at,
    dueDate: inv.due_date,
    paidAt: inv.paid_at,
    cancelled: inv.status === "annulee",
    client: { name: inv.client.name, organisation: inv.client.organisation, email: inv.client.email, country: inv.client.country },
    currency: toCurrency(inv.currency),
    lines: lines.map((l) => ({
      label: pickLabel(l.label, locale),
      qty: Number(l.qty),
      unitCents: l.unit_price_cents,
      lineCents: Math.round(Number(l.qty) * l.unit_price_cents),
    })),
    totalCents: inv.total_cents,
    reference,
  };
}
