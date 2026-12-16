import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { after } from "next/server";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/newsletter";
import { formatMoney, depositCents } from "../money";
import { translator } from "@/lib/i18n-server";
import { getSettings } from "@/lib/settings";
import { sendMail } from "@/lib/resend/send";
import { isReservedAddress } from "@/lib/resend/guard";
import { contractSignedMail, internalMail } from "@/lib/resend/templates-commercial";
import { composeContractBody } from "../contract-body";
import {
  CART_MAX_QTY,
  orderSubmitSchema,
  orderUrl,
  priceCart,
  summarizeOrder,
  type CartLine,
  type CatalogService,
  type PricedLine,
} from "../order";
import { toLocale } from "./data";
import { ensureCart, sessionCartId, MAX_CARTS_PER_HOUR } from "./cart-session";
import { clearProductCart, loadPricedProducts, readProductCart } from "@/lib/shop/server/cart";
import { getProductCatalog } from "@/lib/shop/server/catalog";
import { priceProducts } from "@/lib/shop/products";
import { getDocument } from "./documents";

export { MAX_CARTS_PER_HOUR };
export const MAX_ORDERS_PER_HOUR = 5;
/** Marqueur remplacé par le numéro de commande dans le contrat, au moment de sa création en base. */
export const ORDER_NUMBER_PLACEHOLDER = "__ORDER_NUMBER__";

export async function getCatalog(): Promise<CatalogService[]> {
  const db = createAdminClient();
  const { data } = await db.from("services").select("code,price_mga,delivery_days,orderable,active");
  return (data ?? []).map((s) => ({
    code: s.code,
    priceMga: s.price_mga,
    deliveryDays: s.delivery_days,
    orderable: s.orderable,
    active: s.active,
  }));
}

// ---------------------------------------------------------------------------
// Panier : session par cookie (seule l'empreinte du jeton est stockée)
// ---------------------------------------------------------------------------

export async function readCart(): Promise<CartLine[]> {
  const id = await sessionCartId();
  if (!id) return [];
  const db = createAdminClient();
  const { data } = await db.from("cart_items").select("qty, service:services(code)").eq("cart_id", id);
  return (data ?? []).flatMap((r) => (r.service?.code ? [{ code: r.service.code, qty: r.qty }] : []));
}

export type CartMutation = "ok" | "closed" | "unavailable" | "rate";

export async function addToCart(code: string, ipHash: string): Promise<CartMutation> {
  if (!(await getSettings()).orderingEnabled) return "closed";
  const db = createAdminClient();
  const catalog = await getCatalog();
  const checked = priceCart([{ code, qty: 1 }], catalog);
  if (!checked.ok) return "unavailable";
  const cart = await ensureCart(ipHash);
  if (cart === "rate") return "rate";
  const { data: service } = await db.from("services").select("id").eq("code", code).maybeSingle();
  if (!service) return "unavailable";
  const { data: line } = await db.from("cart_items").select("qty").eq("cart_id", cart.id).eq("service_id", service.id).maybeSingle();
  const qty = Math.min(CART_MAX_QTY, (line?.qty ?? 0) + 1);
  await db.from("cart_items").upsert({ cart_id: cart.id, service_id: service.id, qty }, { onConflict: "cart_id,service_id" });
  await db.from("carts").update({ updated_at: new Date().toISOString() }).eq("id", cart.id);
  return "ok";
}

export async function setCartQty(code: string, qty: number): Promise<void> {
  const id = await sessionCartId();
  if (!id) return;
  const db = createAdminClient();
  const { data: service } = await db.from("services").select("id").eq("code", code).maybeSingle();
  if (!service) return;
  if (!Number.isInteger(qty) || qty < 1) {
    await db.from("cart_items").delete().eq("cart_id", id).eq("service_id", service.id);
    return;
  }
  await db
    .from("cart_items")
    .update({ qty: Math.min(CART_MAX_QTY, qty) })
    .eq("cart_id", id)
    .eq("service_id", service.id);
}

export async function clearCart(): Promise<void> {
  const id = await sessionCartId();
  if (!id) return;
  await createAdminClient().from("cart_items").delete().eq("cart_id", id);
  await clearProductCart();
}

/** Panier chiffré à partir du catalogue ; les articles devenus indisponibles sont retirés. */
export async function loadPricedCart(): Promise<{ items: PricedLine[]; totalCents: number; removed: boolean }> {
  const [lines, catalog] = await Promise.all([readCart(), getCatalog()]);
  const valid: CartLine[] = [];
  let removed = false;
  for (const l of lines) {
    if (priceCart([{ code: l.code, qty: l.qty }], catalog).ok) valid.push(l);
    else {
      removed = true;
      await setCartQty(l.code, 0);
    }
  }
  if (valid.length === 0) return { items: [], totalCents: 0, removed };
  const priced = priceCart(valid, catalog);
  return priced.ok ? { items: priced.items, totalCents: priced.totalCents, removed } : { items: [], totalCents: 0, removed };
}

// ---------------------------------------------------------------------------
// Commande directe
// ---------------------------------------------------------------------------

/** Données de la page de commande : panier chiffré, récapitulatif, et une clé d'idempotence neuve. */
export async function prepareOrder() {
  const [cart, settings, products] = await Promise.all([loadPricedCart(), getSettings(), loadPricedProducts()]);
  const summary = cart.items.length ? summarizeOrder(cart.items, settings.depositPercent, new Date()) : null;
  return {
    ...cart,
    settings,
    summary,
    /** Produits numériques : livrés dès le paiement, hors acompte et hors délai de 5 jours. */
    products: products.items,
    productsCents: products.totalCents,
    /** Total de la commande : forfaits + produits numériques (une seule facture). */
    grandTotalCents: cart.totalCents + products.totalCents,
    idempotencyKey: randomBytes(18).toString("base64url"),
  };
}

/**
 * Jeton de suivi déterministe : dérivé de la clé d'idempotence par HMAC. Si le client valide deux fois,
 * la seconde requête retrouve le même lien (la base ne stocke que l'empreinte).
 */
export function orderTokenFor(idempotencyKey: string): string {
  const secret = process.env.NEWSLETTER_SECRET;
  if (!secret) throw new Error("secret serveur absent");
  return createHmac("sha256", secret).update(`order-token:${idempotencyKey}`).digest("base64url");
}

export type OrderFailure =
  | { ok: false; code: "invalid"; errors: Record<string, string> }
  | { ok: false; code: "closed" | "empty" | "price_changed" | "rate" | "generic" };
export type OrderResult = { ok: true; token: string; number: string; created: boolean } | OrderFailure;

export async function submitOrder(
  raw: unknown,
  ctx: { ipHash: string; expectedTotalCents: number },
): Promise<OrderResult> {
  const settings = await getSettings();
  if (!settings.orderingEnabled) return { ok: false, code: "closed" };

  const parsed = orderSubmitSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path.join("."))] = i.message;
    return { ok: false, code: "invalid", errors };
  }
  const input = parsed.data;
  const db = createAdminClient();

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db
    .from("contracts")
    .select("id", { count: "exact", head: true })
    .eq("signer_ip_hash", ctx.ipHash)
    .gte("signed_at", since);
  if ((count ?? 0) >= MAX_ORDERS_PER_HOUR) return { ok: false, code: "rate" };

  const [lines, catalog] = await Promise.all([readCart(), getCatalog()]);
  if (lines.length === 0) {
    // Double validation : la commande existe peut-être déjà (panier vidé par la première requête).
    const existing = await db.from("orders").select("number").eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (existing.data) {
      return { ok: true, token: orderTokenFor(input.idempotencyKey), number: existing.data.number, created: false };
    }
    return { ok: false, code: "empty" };
  }
  const priced = priceCart(lines, catalog);
  if (!priced.ok) return { ok: false, code: "empty" };
  // Produits numériques du même panier : prix lus en base, jamais dans le navigateur.
  const productSlugs = await readProductCart();
  const pricedProducts = productSlugs.length ? priceProducts(productSlugs, await getProductCatalog()) : null;
  if (pricedProducts && !pricedProducts.ok) return { ok: false, code: "price_changed" };
  const productItems = pricedProducts?.ok ? pricedProducts.items : [];
  const productsCents = pricedProducts?.ok ? pricedProducts.totalCents : 0;
  if (priced.totalCents + productsCents !== ctx.expectedTotalCents) return { ok: false, code: "price_changed" };

  try {
    const locale = toLocale(input.locale);
    const token = orderTokenFor(input.idempotencyKey);
    const offerName = translator(locale, "offers");
    const body = composeContractBody({
      locale,
      reference: ORDER_NUMBER_PLACEHOLDER,
      currency: "MGA",
      client: {
        name: input.client.name,
        organisation: input.brief.organisation,
        email: input.client.email,
        country: input.client.country,
      },
      items: priced.items.map((i) => ({
        label: offerName(`${i.code}.name`),
        qty: i.qty,
        unitCents: i.unitCents,
        lineCents: i.lineCents,
        lotNo: i.lotNo,
        deliveryDays: i.deliveryDays,
      })),
      totalCents: priced.totalCents,
      depositPercent: settings.depositPercent,
    });
    const { data, error } = await db.rpc("create_order", {
      p_client: { ...input.client, organisation: input.brief.organisation } as unknown as Json,
      p_items: priced.items.map((i) => ({ code: i.code, qty: i.qty })) as unknown as Json,
      p_brief: input.brief as unknown as Json,
      p_locale: locale,
      p_idempotency_key: input.idempotencyKey,
      p_token_hash: hashToken(token),
      p_terms_version: body.version,
      p_body: body as unknown as Json,
      p_signer_name: input.signerName,
      p_ip_hash: ctx.ipHash,
      p_deposit_percent: settings.depositPercent,
      p_expected_total_cents: priced.totalCents + productsCents,
      p_products: productItems.map((p) => ({ slug: p.slug })) as unknown as Json,
    });
    if (error || !data) {
      return { ok: false, code: error?.message.includes("prix modifié") ? "price_changed" : "generic" };
    }
    const r = data as { created: boolean; order_id: string; number: string; contract_id: string; invoice_id: string | null };
    if (r.created) {
      await clearCart();
      // E-mails et PDF après la réponse : le client voit sa commande sans attendre.
      after(() => afterOrder(r, input.client.email, input.client.name, locale, token, priced.totalCents, settings.depositPercent, productsCents));
    }
    return { ok: true, token, number: r.number, created: r.created };
  } catch {
    return { ok: false, code: "generic" };
  }
}

async function afterOrder(
  r: { order_id: string; number: string; contract_id: string; invoice_id: string | null },
  email: string,
  name: string,
  locale: ReturnType<typeof toLocale>,
  token: string,
  totalCents: number,
  depositPercent: number,
  productsCents: number,
) {
  // À régler maintenant : acompte des forfaits + produits numériques en totalité (une seule facture).
  const deposit = depositCents(totalCents, depositPercent) + productsCents;
  await sendMail(
    email,
    contractSignedMail(locale, {
      name,
      reference: r.number,
      deposit: formatMoney(deposit, "MGA", locale),
      url: orderUrl(site.url, locale, token),
    }),
  );
  const to = process.env.LEAD_NOTIFY_TO;
  if (to && !isReservedAddress(email)) {
    await sendMail(
      to,
      internalMail(
        `Nouvelle commande ${r.number}`,
        [
          `${name} (${email}) a passé la commande ${r.number} : ${formatMoney(totalCents + productsCents, "MGA", "fr")}${productsCents > 0 ? ` (dont ${formatMoney(productsCents, "MGA", "fr")} de produits numériques)` : ""}.`,
          `Contrat signé, facture émise (${formatMoney(deposit, "MGA", "fr")}, acompte des forfaits${productsCents > 0 ? " + produits numériques" : ""}). Vérifiez le cadrage avant de confirmer l'acompte : l'horloge des 5 jours démarre à cette confirmation.`,
        ],
        `${site.url}/admin/contrats/${r.contract_id}`,
      ),
    );
  }
  await Promise.all([getDocument("contrat", r.contract_id), r.invoice_id ? getDocument("facture", r.invoice_id) : null]).catch(() => null);
}
