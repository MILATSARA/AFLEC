import "server-only";
import { after } from "next/server";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { hashToken } from "@/lib/newsletter";
import { getSettings } from "@/lib/settings";
import { notify, notifyAdmin } from "@/lib/notify";
import { formatMoney } from "@/lib/commercial/money";
import { orderUrl } from "@/lib/commercial/order";
import { productOrderMail } from "@/lib/resend/templates-shop";
import { MAX_ORDERS_PER_HOUR, orderTokenFor, type OrderResult } from "@/lib/commercial/server/orders";
import { toLocale } from "@/lib/commercial/server/data";
import { getDocument } from "@/lib/commercial/server/documents";
import { priceProducts, productOrderSchema, SHOP_TERMS_VERSION } from "../products";
import { clearProductCart, readProductCart } from "./cart";
import { getProductCatalog } from "./catalog";

/**
 * Commande de produits numériques seuls : pas de cadrage ni de contrat, une facture « boutique » réglée en totalité.
 * Même garde-fous que la commande de forfaits : prix recalculés en base, total comparé à celui affiché, clé
 * d'idempotence, plafond horaire et réponse inchangée si le client valide deux fois.
 */
export async function submitProductOrder(raw: unknown, ctx: { ipHash: string; expectedTotalCents: number }): Promise<OrderResult> {
  const settings = await getSettings();
  if (!settings.orderingEnabled) return { ok: false, code: "closed" };

  const parsed = productOrderSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path.join("."))] = i.message;
    return { ok: false, code: "invalid", errors };
  }
  const input = parsed.data;
  const db = createAdminClient();

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("accepted_ip_hash", ctx.ipHash)
    .gte("accepted_at", since);
  if ((count ?? 0) >= MAX_ORDERS_PER_HOUR) return { ok: false, code: "rate" };

  const slugs = await readProductCart();
  if (slugs.length === 0) {
    // Double validation : la commande existe peut-être déjà (panier vidé par la première requête).
    const existing = await db.from("orders").select("number").eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (existing.data) return { ok: true, token: orderTokenFor(input.idempotencyKey), number: existing.data.number, created: false };
    return { ok: false, code: "empty" };
  }
  const priced = priceProducts(slugs, await getProductCatalog());
  if (!priced.ok) return { ok: false, code: "price_changed" };
  if (priced.totalCents !== ctx.expectedTotalCents) return { ok: false, code: "price_changed" };

  try {
    const locale = toLocale(input.locale);
    const token = orderTokenFor(input.idempotencyKey);
    const { data, error } = await db.rpc("create_product_order", {
      p_client: { ...input.client } as unknown as Json,
      p_products: priced.items.map((p) => ({ slug: p.slug })) as unknown as Json,
      p_locale: locale,
      p_idempotency_key: input.idempotencyKey,
      p_token_hash: hashToken(token),
      p_terms_version: SHOP_TERMS_VERSION,
      p_signer_name: input.signerName,
      p_ip_hash: ctx.ipHash,
      p_expected_total_cents: priced.totalCents,
    });
    if (error || !data) return { ok: false, code: error?.message.includes("prix modifié") ? "price_changed" : "generic" };
    const r = data as { created: boolean; order_id: string; number: string; invoice_id: string | null };
    if (r.created) {
      await clearProductCart();
      after(async () => {
        await notify({
          kind: "product_order_created",
          entityId: r.order_id,
          to: input.client.email,
          locale,
          mail: productOrderMail(locale, {
            name: input.client.name,
            number: r.number,
            amount: formatMoney(priced.totalCents, "MGA", locale),
            url: orderUrl(site.url, locale, token),
          }),
        });
        await notifyAdmin({
          kind: "product_order_created",
          entityId: r.order_id,
          subject: `Nouvelle commande de produits numériques ${r.number}`,
          lines: [`${input.client.name} (${input.client.email}) a commandé ${priced.items.length} produit(s) numérique(s) : ${formatMoney(priced.totalCents, "MGA", "fr")}. Les fichiers partent dès la confirmation du paiement.`],
          path: "/admin/paiements",
        });
        if (r.invoice_id) await getDocument("facture", r.invoice_id).catch(() => null);
      });
    }
    return { ok: true, token, number: r.number, created: r.created };
  } catch {
    return { ok: false, code: "generic" };
  }
}
