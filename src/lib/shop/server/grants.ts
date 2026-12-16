import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken, looksLikeToken } from "@/lib/newsletter";
import { grantExpiry, GRANT_MAX_RENEWALS, grantState, maxDownloadsFor, parseFiles, type GrantState, type ProductFile } from "../products";
import type { ClientSession } from "@/lib/portal/server/session";
import { grantTokenFor } from "./tokens";

/** Statuts de commande à partir desquels un acheteur a droit à ses fichiers (réglée, en cours, livrée). */
export const PAID_ORDER_STATUSES = ["paye", "en_cours", "livre"] as const;

export interface GrantView {
  id: string;
  productId: string;
  slug: string;
  title: unknown;
  files: ProductFile[];
  expiresAt: string;
  maxDownloads: number;
  used: number;
  renewals: number;
  state: GrantState;
  /** Commande ou inscription gratuite. */
  source: "order" | "signup";
}

type GrantRow = {
  id: string;
  product_id: string;
  order_id: string | null;
  signup_id: string | null;
  expires_at: string;
  max_downloads: number;
  used: number;
  renewals: number;
  product: { slug: string; title: unknown; files: unknown } | null;
};

const SELECT = "id,product_id,order_id,signup_id,expires_at,max_downloads,used,renewals,product:products(slug,title,files)";

function view(g: GrantRow, now: Date): GrantView {
  return {
    id: g.id,
    productId: g.product_id,
    slug: g.product?.slug ?? "",
    title: g.product?.title ?? {},
    files: parseFiles(g.product?.files),
    expiresAt: g.expires_at,
    maxDownloads: g.max_downloads,
    used: g.used,
    renewals: g.renewals,
    state: grantState(g, now),
    source: g.order_id ? "order" : "signup",
  };
}

/**
 * Droits de téléchargement d'une commande réglée. Idempotent et auto-réparant : le jeton est dérivé de l'identifiant,
 * (commande, produit) est unique, et un rejeu (webhook répété, validation manuelle répétée, rechargement de page)
 * retrouve les mêmes droits sans en créer de nouveaux. Rien n'est créé tant que la commande n'est pas réglée.
 */
export async function ensureOrderGrants(orderId: string, now: Date = new Date()): Promise<GrantView[]> {
  const db = createAdminClient();
  const { data: order } = await db.from("orders").select("id,status").eq("id", orderId).maybeSingle();
  if (!order || !(PAID_ORDER_STATUSES as readonly string[]).includes(order.status)) return [];

  const { data: items } = await db
    .from("order_items")
    .select("product_id, product:products(files)")
    .eq("order_id", orderId)
    .not("product_id", "is", null);
  const wanted = (items ?? []).flatMap((i) => (i.product_id ? [{ productId: i.product_id, files: parseFiles(i.product?.files).length }] : []));
  if (wanted.length === 0) return [];

  const { data: existing } = await db.from("download_grants").select("product_id").eq("order_id", orderId);
  const have = new Set((existing ?? []).map((g) => g.product_id));
  for (const w of wanted) {
    if (have.has(w.productId)) continue;
    const id = randomUUID();
    const { error } = await db.from("download_grants").insert({
      id,
      order_id: orderId,
      product_id: w.productId,
      token_hash: hashToken(grantTokenFor(id)),
      expires_at: grantExpiry(now).toISOString(),
      max_downloads: maxDownloadsFor(w.files),
    });
    // 23505 : un autre appel simultané a créé le droit entre-temps, c'est le résultat voulu.
    if (error && error.code !== "23505") console.error("[boutique] droit de téléchargement non créé");
  }
  return listOrderGrants(orderId, now);
}

export async function listOrderGrants(orderId: string, now: Date = new Date()): Promise<GrantView[]> {
  const { data } = await createAdminClient().from("download_grants").select(SELECT).eq("order_id", orderId).order("created_at");
  return (data ?? []).map((g) => view(g as GrantRow, now));
}

/** Droit retrouvé par son identifiant ET son jeton : l'un sans l'autre ne donne rien. */
export async function findGrantByToken(grantId: string, token: string, now: Date = new Date()): Promise<GrantView | null> {
  if (!z.uuid().safeParse(grantId).success || !looksLikeToken(token)) return null;
  const { data } = await createAdminClient()
    .from("download_grants")
    .select(SELECT)
    .eq("id", grantId)
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  return data ? view(data as GrantRow, now) : null;
}

export type RenewResult = "ok" | "invalid" | "limit" | "unpaid";

/** Nouveau lien pour un acheteur : 30 jours et un compteur remis à zéro, trois fois au plus. */
export async function renewOrderGrant(grantId: string, actor: string, now: Date = new Date()): Promise<RenewResult> {
  const { error } = await createAdminClient().rpc("renew_download_grant", {
    p_grant_id: grantId,
    p_actor: actor,
    p_days: 30,
    p_now: now.toISOString(),
  });
  if (!error) return "ok";
  if (error.message.includes("épuisés")) return "limit";
  if (error.message.includes("impossible")) return "unpaid";
  return "invalid";
}

/** Une inscription confirmée retrouve ses fichiers : droit expiré ou épuisé renouvelé (trois fois au plus). */
export async function renewSignupGrant(signupId: string, now: Date = new Date()): Promise<"ok" | "limit" | "none"> {
  const db = createAdminClient();
  const { data: g } = await db.from("download_grants").select("id,renewals,used,max_downloads,expires_at").eq("signup_id", signupId).maybeSingle();
  if (!g) return "none";
  if (grantState(g, now) === "ok") return "ok";
  if (g.renewals >= GRANT_MAX_RENEWALS) return "limit";
  const { data } = await db
    .from("download_grants")
    .update({ used: 0, renewals: g.renewals + 1, expires_at: grantExpiry(now).toISOString() })
    .eq("id", g.id)
    .eq("renewals", g.renewals)
    .select("id");
  return data && data.length > 0 ? "ok" : "limit";
}

/**
 * Achats d'un client connecté. La liste des commandes et des droits est lue avec SA session : la sécurité par ligne
 * ne rend que ce qui lui appartient. Les fiches produit (fichiers compris) sont ensuite lues côté serveur.
 */
export async function listPurchases(
  db: ClientSession["db"],
  now: Date = new Date(),
): Promise<{ orderNumber: string; orderStatus: string; grants: GrantView[] }[]> {
  const { data } = await db
    .from("orders")
    .select("number,status, grants:download_grants(id,product_id,order_id,signup_id,expires_at,max_downloads,used,renewals)")
    .in("status", [...PAID_ORDER_STATUSES])
    .order("created_at", { ascending: false });
  const orders = (data ?? []).filter((o) => (o.grants ?? []).length > 0);
  const productIds = [...new Set(orders.flatMap((o) => (o.grants ?? []).map((g) => g.product_id)))];
  if (productIds.length === 0) return [];
  const { data: products } = await createAdminClient().from("products").select("id,slug,title,files").in("id", productIds);
  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  return orders.map((o) => ({
    orderNumber: o.number,
    orderStatus: o.status,
    grants: (o.grants ?? []).map((g) => view({ ...g, product: byId.get(g.product_id) ?? null }, now)),
  }));
}
