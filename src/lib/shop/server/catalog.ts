import "server-only";
import { getOffer } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Tables } from "@/lib/supabase/database.types";
import { pickLabel, translator } from "@/lib/i18n-server";
import { entryHref, type CatalogEntry, type ItemType } from "../catalog";
import type { CatalogProduct } from "../products";

export type ProductRow = Tables<"products">;

const asKind = (v: string): "payant" | "gratuit" => (v === "gratuit" ? "gratuit" : "payant");

/** Produits tels que le panier les voit : le prix vient toujours de la base, jamais du navigateur. */
export async function getProductCatalog(): Promise<CatalogProduct[]> {
  const { data } = await createAdminClient().from("products").select("slug,kind,price_mga,active");
  return (data ?? []).map((p) => ({ slug: p.slug, kind: asKind(p.kind), priceMga: p.price_mga, active: p.active }));
}

/** Une fiche publique : seuls les produits actifs existent pour le public (le produit de démonstration est masqué). */
export async function getPublicProduct(slug: string): Promise<ProductRow | null> {
  const { data } = await createAdminClient().from("products").select("*").eq("slug", slug).eq("active", true).maybeSingle();
  return data;
}

/** Catalogue unifié (vue `catalog_items`) : forfaits, produits numériques et formule d'abonnement actifs. */
export async function loadCatalogEntries(locale: string): Promise<CatalogEntry[]> {
  const { data } = await createAdminClient().from("catalog_items").select("*").eq("active", true);
  const offers = translator(locale, "offers");
  return (data ?? []).flatMap((r): CatalogEntry[] => {
    const type = r.item_type as ItemType;
    const slug = r.slug;
    if (!slug || (type !== "forfait" && type !== "produit" && type !== "abonnement")) return [];
    // Les forfaits ont leurs textes dans les messages (trilingues, relus) ; les autres sont saisis en base.
    const fromMessages = type === "forfait" && !!getOffer(slug);
    return [
      {
        type,
        slug,
        title: fromMessages ? offers(`${slug}.name`) : pickLabel(r.title, locale),
        summary: fromMessages ? offers(`${slug}.summary`) : pickLabel(r.description, locale),
        priceMga: r.price_mga,
        sectors: r.sectors ?? [],
        kind: r.kind,
        languages: r.languages ?? [],
        deliveryDays: r.delivery_days,
        billingInterval: r.billing_interval,
        href: entryHref(locale, type, slug),
      },
    ];
  });
}

/** Slugs des produits actifs (plan du site) ; vide si la base est injoignable. */
export async function listActiveProductSlugs(): Promise<string[]> {
  try {
    const { data } = await createAdminClient().from("products").select("slug").eq("active", true);
    return (data ?? []).map((p) => p.slug);
  } catch {
    return [];
  }
}
