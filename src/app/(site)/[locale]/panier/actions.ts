"use server";

import { redirect } from "next/navigation";
import { isLocale, routing } from "@/i18n/routing";
import { addToCart, setCartQty } from "@/lib/commercial/server/orders";
import { requestIpHash } from "@/lib/commercial/server/request";
import { addProductToCart, removeProductFromCart } from "@/lib/shop/server/cart";

function localeOf(formData: FormData) {
  const raw = String(formData.get("locale") ?? "");
  return isLocale(raw) ? raw : routing.defaultLocale;
}

const CODE = /^[a-z0-9-]{2,60}$/;

/** Ajoute un forfait au panier (refusé tant que la commande en ligne est fermée). */
export async function addToCartAction(formData: FormData) {
  const locale = localeOf(formData);
  const code = String(formData.get("code") ?? "");
  if (!CODE.test(code)) redirect(`/${locale}/panier?e=unavailable`);
  const r = await addToCart(code, await requestIpHash());
  redirect(r === "ok" ? `/${locale}/panier?added=1` : `/${locale}/panier?e=${r}`);
}

/** Ajoute un produit numérique au panier (une seule unité ; refusé tant que la commande en ligne est fermée). */
export async function addProductAction(formData: FormData) {
  const locale = localeOf(formData);
  const slug = String(formData.get("slug") ?? "");
  if (!CODE.test(slug)) redirect(`/${locale}/panier?e=unavailable`);
  const r = await addProductToCart(slug, await requestIpHash());
  redirect(r === "ok" ? `/${locale}/panier?added=1` : `/${locale}/panier?e=${r}`);
}

/** Retire un produit numérique du panier. */
export async function removeProductAction(formData: FormData) {
  const locale = localeOf(formData);
  const slug = String(formData.get("slug") ?? "");
  if (CODE.test(slug)) await removeProductFromCart(slug);
  redirect(`/${locale}/panier`);
}

/** Modifie la quantité ou retire une ligne (quantité 0). */
export async function updateCartAction(formData: FormData) {
  const locale = localeOf(formData);
  const code = String(formData.get("code") ?? "");
  if (CODE.test(code)) {
    const remove = formData.get("intent") === "remove";
    await setCartQty(code, remove ? 0 : Number(formData.get("qty")));
  }
  redirect(`/${locale}/panier`);
}
