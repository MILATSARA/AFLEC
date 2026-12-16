import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { safeFileName } from "@/lib/portal/server/projects";
import { parseFiles, productAdminSchema, type ProductAdminInput, type ProductFile } from "../products";
import { PRODUCTS_BUCKET } from "./downloads";
import { PAID_ORDER_STATUSES } from "./grants";

export const PRODUCT_FILE_MAX_BYTES = 50 * 1024 * 1024;
export const PRODUCT_MAX_FILES = 20;

export type AdminProduct = Tables<"products"> & {
  fileList: ProductFile[];
  sales: number;
  revenueCents: number;
  downloads: number;
  signups: number;
  confirmedSignups: number;
};

/** Produits avec leurs statistiques simples : ventes (commandes réglées), téléchargements, inscriptions. */
export async function loadAdminProducts(): Promise<AdminProduct[]> {
  const db = createAdminClient();
  const [{ data: products }, { data: items }, { data: grants }, { data: signups }] = await Promise.all([
    db.from("products").select("*").order("created_at", { ascending: false }),
    db.from("order_items").select("product_id,unit_price_cents,qty, order:orders(status)").not("product_id", "is", null),
    db.from("download_grants").select("product_id,used"),
    db.from("lead_magnet_signups").select("product_id,confirmed_at"),
  ]);
  return (products ?? []).map((p) => {
    const sold = (items ?? []).filter((i) => i.product_id === p.id && i.order && (PAID_ORDER_STATUSES as readonly string[]).includes(i.order.status));
    const mine = (signups ?? []).filter((s) => s.product_id === p.id);
    return {
      ...p,
      fileList: parseFiles(p.files),
      sales: sold.reduce((s, i) => s + i.qty, 0),
      revenueCents: sold.reduce((s, i) => s + i.qty * i.unit_price_cents, 0),
      downloads: (grants ?? []).filter((g) => g.product_id === p.id).reduce((s, g) => s + g.used, 0),
      signups: mine.length,
      confirmedSignups: mine.filter((s) => s.confirmed_at).length,
    };
  });
}

export async function getAdminProduct(id: string): Promise<AdminProduct | null> {
  return (await loadAdminProducts()).find((p) => p.id === id) ?? null;
}

export type SaveProductResult = { ok: true; id: string } | { ok: false; code: "invalid" | "slug_taken" | "no_file" | "generic" };

/** Création ou modification d'un produit. Un produit sans fichier ne peut pas être mis en vente (garde aussi en base). */
export async function saveProduct(raw: unknown, id: string | null): Promise<SaveProductResult> {
  const parsed = productAdminSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const p: ProductAdminInput = parsed.data;
  const db = createAdminClient();
  const row = {
    kind: p.kind,
    title: p.title,
    description: p.description,
    sectors: p.sectors,
    languages: p.languages,
    price_mga: p.kind === "payant" ? p.priceMga : null,
    price_eur_cents: p.kind === "payant" ? p.priceEurCents : null,
    active: p.active,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = id
    ? await db.from("products").update(row).eq("id", id).select("id").maybeSingle()
    : await db.from("products").insert({ ...row, slug: p.slug }).select("id").maybeSingle();
  if (error) {
    if (error.code === "23505") return { ok: false, code: "slug_taken" };
    if (error.code === "23514") return { ok: false, code: "no_file" };
    return { ok: false, code: "generic" };
  }
  return data ? { ok: true, id: data.id } : { ok: false, code: "generic" };
}

export async function prepareProductUpload(
  productId: string,
  fileName: string,
  size: number,
): Promise<{ ok: true; path: string; token: string } | { ok: false }> {
  if (!Number.isFinite(size) || size < 1 || size > PRODUCT_FILE_MAX_BYTES) return { ok: false };
  const db = createAdminClient();
  const { data: product } = await db.from("products").select("id,files").eq("id", productId).maybeSingle();
  if (!product || parseFiles(product.files).length >= PRODUCT_MAX_FILES) return { ok: false };
  const path = `${product.id}/${randomUUID().slice(0, 8)}-${safeFileName(fileName)}`;
  const { data, error } = await db.storage.from(PRODUCTS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false };
  return { ok: true, path, token: data.token };
}

/** Enregistre un fichier téléversé (le chemin doit appartenir à ce produit et exister dans le stockage). */
export async function registerProductFile(productId: string, path: string, name: string, size: number): Promise<boolean> {
  const prefix = `${productId}/`;
  if (!path.startsWith(prefix) || path.includes("..")) return false;
  const db = createAdminClient();
  const file = path.slice(prefix.length);
  const { data: found } = await db.storage.from(PRODUCTS_BUCKET).list(productId, { search: file, limit: 5 });
  if (!(found ?? []).some((o) => o.name === file)) return false;
  const { data: product } = await db.from("products").select("files").eq("id", productId).maybeSingle();
  if (!product) return false;
  const files = parseFiles(product.files);
  if (files.length >= PRODUCT_MAX_FILES || files.some((f) => f.path === path)) return files.some((f) => f.path === path);
  const next = [...files, { path, name: name.slice(0, 160) || file, size: Math.max(0, Math.trunc(size)) }];
  const { error } = await db.from("products").update({ files: next as unknown as NonNullable<Json>, updated_at: new Date().toISOString() }).eq("id", productId);
  return !error;
}

/** Retire un fichier du produit et du stockage. Un produit actif doit garder au moins un fichier. */
export async function removeProductFile(productId: string, index: number): Promise<"ok" | "last_file" | "missing"> {
  const db = createAdminClient();
  const { data: product } = await db.from("products").select("files,active").eq("id", productId).maybeSingle();
  if (!product) return "missing";
  const files = parseFiles(product.files);
  const target = files[index];
  if (!target) return "missing";
  if (product.active && files.length <= 1) return "last_file";
  const next = files.filter((_, i) => i !== index);
  const { error } = await db.from("products").update({ files: next as unknown as NonNullable<Json>, updated_at: new Date().toISOString() }).eq("id", productId);
  if (error) return "missing";
  await db.storage.from(PRODUCTS_BUCKET).remove([target.path]);
  return "ok";
}

/** Aperçu administrateur : URL signée de 60 secondes (ne compte pas comme un téléchargement d'acheteur). */
export async function previewProductFile(productId: string, index: number): Promise<string | null> {
  const db = createAdminClient();
  const { data: product } = await db.from("products").select("files").eq("id", productId).maybeSingle();
  const file = product ? parseFiles(product.files)[index] : undefined;
  if (!file) return null;
  const { data } = await db.storage.from(PRODUCTS_BUCKET).createSignedUrl(file.path, 60, { download: file.name });
  return data?.signedUrl ?? null;
}
