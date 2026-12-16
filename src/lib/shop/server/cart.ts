import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { ensureCart, sessionCartId } from "@/lib/commercial/server/cart-session";
import { getSettings } from "@/lib/settings";
import { priceProducts, SLUG_PATTERN, type PricedProduct } from "../products";
import { getProductCatalog } from "./catalog";

export type ProductCartMutation = "ok" | "closed" | "unavailable" | "rate";

/** Slugs des produits du panier de la session. */
export async function readProductCart(): Promise<string[]> {
  const id = await sessionCartId();
  if (!id) return [];
  const { data } = await createAdminClient().from("cart_products").select("product:products(slug)").eq("cart_id", id);
  return (data ?? []).flatMap((r) => (r.product?.slug ? [r.product.slug] : []));
}

/** Ajoute un produit payant (une seule unité). Refusé tant que la commande en ligne est fermée. */
export async function addProductToCart(slug: string, ipHash: string): Promise<ProductCartMutation> {
  if (!(await getSettings()).orderingEnabled) return "closed";
  if (!SLUG_PATTERN.test(slug)) return "unavailable";
  const db = createAdminClient();
  const catalog = await getProductCatalog();
  if (!priceProducts([slug], catalog).ok) return "unavailable";
  const cart = await ensureCart(ipHash);
  if (cart === "rate") return "rate";
  const { data: product } = await db.from("products").select("id").eq("slug", slug).maybeSingle();
  if (!product) return "unavailable";
  const { error } = await db.from("cart_products").upsert({ cart_id: cart.id, product_id: product.id }, { onConflict: "cart_id,product_id" });
  if (error) return "unavailable";
  await db.from("carts").update({ updated_at: new Date().toISOString() }).eq("id", cart.id);
  return "ok";
}

export async function removeProductFromCart(slug: string): Promise<void> {
  const id = await sessionCartId();
  if (!id || !SLUG_PATTERN.test(slug)) return;
  const db = createAdminClient();
  const { data: product } = await db.from("products").select("id").eq("slug", slug).maybeSingle();
  if (product) await db.from("cart_products").delete().eq("cart_id", id).eq("product_id", product.id);
}

export async function clearProductCart(): Promise<void> {
  const id = await sessionCartId();
  if (!id) return;
  await createAdminClient().from("cart_products").delete().eq("cart_id", id);
}

export interface PricedProductLine extends PricedProduct {
  title: Json;
  languages: string[];
}

/** Produits du panier chiffrés à partir de la base ; ceux devenus indisponibles sont retirés. */
export async function loadPricedProducts(): Promise<{ items: PricedProductLine[]; totalCents: number; removed: boolean }> {
  const slugs = await readProductCart();
  if (slugs.length === 0) return { items: [], totalCents: 0, removed: false };
  const catalog = await getProductCatalog();
  const valid: string[] = [];
  let removed = false;
  for (const slug of slugs) {
    if (priceProducts([slug], catalog).ok) valid.push(slug);
    else {
      removed = true;
      await removeProductFromCart(slug);
    }
  }
  const priced = priceProducts(valid, catalog);
  if (!priced.ok) return { items: [], totalCents: 0, removed };
  const { data } = await createAdminClient().from("products").select("slug,title,languages").in("slug", valid);
  const meta = new Map((data ?? []).map((p) => [p.slug, p]));
  return {
    items: priced.items.map((i) => ({ ...i, title: meta.get(i.slug)?.title ?? {}, languages: meta.get(i.slug)?.languages ?? [] })),
    totalCents: priced.totalCents,
    removed,
  };
}
