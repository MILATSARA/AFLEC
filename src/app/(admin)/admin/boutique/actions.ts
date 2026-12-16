"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { PRODUCT_LANGUAGES } from "@/lib/shop/products";
import { SECTORS } from "@/lib/commercial/order";
import { prepareProductUpload, previewProductFile, registerProductFile, removeProductFile, saveProduct } from "@/lib/shop/server/admin";

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin.user.email ?? admin.user.id;
}

const uuid = z.uuid();
const text = (formData: FormData, k: string) => String(formData.get(k) ?? "");

function back(id: string | null, query: string): never {
  revalidatePath("/admin/boutique");
  // Une erreur à la création ramène au formulaire vide (« nouveau »), jamais à la liste qui ne l'affiche pas.
  redirect(`/admin/boutique/${id ?? "nouveau"}?${query}`);
}

/** Création ou modification d'un produit (le slug ne change plus une fois créé : il fait partie des liens). */
export async function saveProductAction(formData: FormData) {
  await requireAdmin();
  const rawId = text(formData, "productId");
  const id = uuid.safeParse(rawId).success ? rawId : null;
  const eur = text(formData, "priceEur").trim();
  const price = text(formData, "priceMga").trim();
  const kind = text(formData, "kind");
  const r = await saveProduct(
    {
      slug: text(formData, "slug").trim(),
      kind,
      title: { fr: text(formData, "title_fr"), en: text(formData, "title_en"), mg: text(formData, "title_mg") },
      description: { fr: text(formData, "description_fr"), en: text(formData, "description_en"), mg: text(formData, "description_mg") },
      sectors: SECTORS.filter((s) => formData.get(`sector_${s}`) === "on"),
      languages: PRODUCT_LANGUAGES.filter((l) => formData.get(`lang_${l}`) === "on"),
      priceMga: kind === "payant" && price !== "" ? Number(price) : null,
      priceEurCents: kind === "payant" && eur !== "" ? Math.round(Number(eur) * 100) : null,
      active: formData.get("active") === "on",
    },
    id,
  );
  if (!r.ok) back(id, `error=${r.code}`);
  back(r.id, "done=saved");
}

/** Étape 1 du dépôt d'un fichier : jeton de téléversement direct vers le stockage privé. */
export async function prepareProductUploadAction(productId: string, fileName: string, size: number) {
  await requireAdmin();
  if (!uuid.safeParse(productId).success) return { ok: false as const };
  const r = await prepareProductUpload(productId, String(fileName), Number(size));
  return r.ok ? { ok: true as const, path: r.path, token: r.token } : { ok: false as const };
}

/** Étape 2 : enregistre le fichier téléversé dans la fiche du produit. */
export async function registerProductFileAction(productId: string, path: string, name: string, size: number) {
  await requireAdmin();
  if (!uuid.safeParse(productId).success) return { ok: false as const };
  return { ok: await registerProductFile(productId, String(path), String(name), Number(size)) };
}

export async function removeProductFileAction(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "productId");
  if (!uuid.safeParse(id).success) redirect("/admin/boutique");
  if (formData.get("confirm") !== "on") back(id, "error=confirm");
  const r = await removeProductFile(id, Number(text(formData, "index")));
  back(id, r === "ok" ? "done=removed" : r === "last_file" ? "error=last_file" : "error=generic");
}

/** Aperçu d'un fichier par l'administrateur : redirection vers une URL signée de 60 secondes. */
export async function previewProductFileAction(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "productId");
  if (!uuid.safeParse(id).success) redirect("/admin/boutique");
  const url = await previewProductFile(id, Number(text(formData, "index")));
  if (!url) back(id, "error=generic");
  redirect(url);
}
