import "server-only";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { notify, notifyAdmin } from "@/lib/notify";
import { purchaseDeliveredMail } from "@/lib/resend/templates-shop";
import { toLocale } from "@/lib/commercial/server/data";
import { grantPageUrl } from "../products";
import { ensureOrderGrants } from "./grants";
import { grantTokenFor } from "./tokens";

/**
 * Livraison immédiate des produits numériques d'une facture réglée : droits de téléchargement créés (une seule fois,
 * même si le webhook ou la validation manuelle est rejoué) puis e-mail des liens (envoi unique par commande).
 * Ne lève jamais : un échec ne doit pas empêcher la confirmation du paiement ; la page de suivi répare les droits.
 */
export async function deliverPaidProducts(invoiceId: string): Promise<void> {
  try {
    const db = createAdminClient();
    const { data: inv } = await db
      .from("invoices")
      .select("id,status,kind,order_id, order:orders(number,locale, client:clients(name,email))")
      .eq("id", invoiceId)
      .maybeSingle();
    if (!inv || inv.status !== "payee" || !inv.order_id || !inv.order?.client) return;
    if (inv.kind !== "boutique" && inv.kind !== "acompte") return;

    const grants = await ensureOrderGrants(inv.order_id);
    if (grants.length === 0) return;

    const locale = toLocale(inv.order.locale);
    const client = inv.order.client;
    await notify({
      kind: "products_delivered",
      entityId: inv.order_id,
      to: client.email,
      locale,
      mail: purchaseDeliveredMail(locale, {
        name: client.name,
        number: inv.order.number,
        items: grants.map((g) => ({ title: pickLabel(g.title, locale), url: grantPageUrl(site.url, locale, g.id, grantTokenFor(g.id)) })),
        expires: formatDate(grants.map((g) => g.expiresAt).sort()[0], locale),
        spaceUrl: `${site.url}/${locale}/espace`,
      }),
    });
    await notifyAdmin({
      kind: "product_sale",
      entityId: inv.order_id,
      subject: `Vente boutique : ${inv.order.number}`,
      lines: [`${client.name} (${client.email}) a réglé ${grants.length} produit(s) numérique(s). Les liens de téléchargement lui ont été envoyés.`],
      path: "/admin/boutique",
    });
  } catch {
    console.error("[boutique] livraison non terminée (sera réparée à la prochaine visite)");
  }
}
