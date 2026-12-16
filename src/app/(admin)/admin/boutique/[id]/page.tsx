import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { pickLabel } from "@/lib/i18n-server";
import { SECTORS } from "@/lib/commercial/order";
import { PRODUCT_LANGUAGES } from "@/lib/shop/products";
import { getAdminProduct } from "@/lib/shop/server/admin";
import { ProductFileUploader } from "@/components/admin/ProductFileUploader";
import { saveProductAction, previewProductFileAction, removeProductFileAction } from "../actions";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  invalid: "Produit invalide : vérifiez le titre en français, le prix (Ariary entiers, au moins 1) et les langues.",
  slug_taken: "Ce code est déjà utilisé par un autre produit.",
  no_file: "Un produit ne peut pas être mis en vente sans fichier : ajoutez d'abord un fichier.",
  confirm: "Cochez la case pour confirmer le retrait du fichier.",
  last_file: "Un produit en vente doit garder au moins un fichier : masquez-le d'abord.",
  generic: "Opération impossible. Réessayez.",
};
const DONE: Record<string, string> = { saved: "Produit enregistré.", removed: "Fichier retiré." };
const input = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";
const LANG_NAMES = { fr: "Français", en: "Anglais", mg: "Malagasy" } as const;
const SECTOR_NAMES = { agriculture: "Agriculture", peche: "Pêche", elevage: "Élevage", environnement: "Environnement", autre: "Autre" } as const;

export default async function AdminProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  if (!(await getAdminUser())) redirect("/admin/login");
  const { id } = await params;
  const { error, done } = await searchParams;
  const isNew = id === "nouveau";
  if (!isNew && !z.uuid().safeParse(id).success) notFound();
  const p = isNew ? null : await getAdminProduct(id);
  if (!isNew && !p) notFound();
  const lbl = (k: "title" | "description", l: "fr" | "en" | "mg") => (p ? ((p[k] as Record<string, string> | null)?.[l] ?? "") : "");

  return (
    <div className="max-w-3xl">
      <Link href="/admin/boutique" className="text-sm text-muted underline">Retour à la boutique</Link>
      <h1 className="mt-3 text-3xl font-bold">{p ? pickLabel(p.title, "fr") : "Nouveau produit"}</h1>
      {error ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{ERRORS[error] ?? ERRORS.generic}</p> : null}
      {done && DONE[done] ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{DONE[done]}</p> : null}

      <form action={saveProductAction} className="mt-6 space-y-4 rounded border border-line bg-white p-4">
        <input type="hidden" name="productId" value={p?.id ?? ""} />
        {p ? <input type="hidden" name="slug" value={p.slug} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="slug">Code (minuscules, chiffres, tirets)</label>
            <input id="slug" name="slug" defaultValue={p?.slug} disabled={!!p} required pattern="[a-z0-9\-]{2,60}" className={input} />
            {p ? <p className="mt-1 text-xs text-muted">Le code ne change plus : il fait partie des liens du produit.</p> : null}
          </div>
          <div>
            <label htmlFor="kind">Type</label>
            <select id="kind" name="kind" defaultValue={p?.kind ?? "payant"} className={input}>
              <option value="payant">Payant</option>
              <option value="gratuit">Gratuit (contre inscription par e-mail)</option>
            </select>
          </div>
        </div>
        {(["fr", "en", "mg"] as const).map((l) => (
          <fieldset key={l} className="space-y-2 rounded border border-line p-3">
            <legend className="px-1 text-sm font-semibold">{LANG_NAMES[l]}{l === "mg" ? " (ébauche à faire relire)" : ""}</legend>
            <div>
              <label htmlFor={`title_${l}`}>Titre{l === "fr" ? " *" : ""}</label>
              <input id={`title_${l}`} name={`title_${l}`} defaultValue={lbl("title", l)} required={l === "fr"} maxLength={160} className={input} />
            </div>
            <div>
              <label htmlFor={`description_${l}`}>Description (une ligne vide sépare les paragraphes)</label>
              <textarea id={`description_${l}`} name={`description_${l}`} defaultValue={lbl("description", l)} rows={4} maxLength={4000} className={input} />
            </div>
          </fieldset>
        ))}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="priceMga">Prix en Ariary (entier, produits payants)</label>
            <input id="priceMga" name="priceMga" type="number" min={1} step={1} defaultValue={p?.price_mga ?? ""} className={input} />
          </div>
          <div>
            <label htmlFor="priceEur">Prix en euros (facultatif)</label>
            <input id="priceEur" name="priceEur" type="number" min={0} step="0.01" defaultValue={p?.price_eur_cents != null ? p.price_eur_cents / 100 : ""} className={input} />
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">Langues disponibles</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            {PRODUCT_LANGUAGES.map((l) => (
              <label key={l} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name={`lang_${l}`} defaultChecked={p ? p.languages.includes(l) : l === "fr"} className="h-5 w-5" /> {LANG_NAMES[l]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold">Secteurs concernés (aucun coché = tous les secteurs)</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            {SECTORS.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name={`sector_${s}`} defaultChecked={p?.sectors.includes(s)} className="h-5 w-5" /> {SECTOR_NAMES[s]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={p?.active} className="mt-1 h-5 w-5" />
          <span>En vente (visible dans la boutique). Il faut au moins un fichier. Ne mettez en vente qu&apos;un produit dont vous détenez les droits et dont les conditions de vente ont été validées.</span>
        </label>
        <button className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer</button>
      </form>

      {p ? (
        <section aria-labelledby="files" className="mt-8">
          <h2 id="files" className="text-xl font-semibold">Fichiers livrés à l&apos;acheteur</h2>
          {p.fileList.length === 0 ? <p className="mt-2 text-sm text-muted">Aucun fichier pour le moment.</p> : null}
          <ul className="mt-2 divide-y divide-line rounded border border-line bg-white">
            {p.fileList.map((f, i) => (
              <li key={f.path} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>{f.name} <span className="text-muted">({Math.max(1, Math.round(f.size / 1024))} Ko)</span></span>
                <span className="flex flex-wrap items-center gap-3">
                  <form action={previewProductFileAction}>
                    <input type="hidden" name="productId" value={p.id} />
                    <input type="hidden" name="index" value={i} />
                    <button className="underline">Aperçu</button>
                  </form>
                  <form action={removeProductFileAction} className="flex items-center gap-2">
                    <input type="hidden" name="productId" value={p.id} />
                    <input type="hidden" name="index" value={i} />
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="confirm" /> confirmer</label>
                    <button className="underline">Retirer</button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
          <ProductFileUploader productId={p.id} />
          <p className="mt-2 text-xs text-muted">Filigrane au nom de l&apos;acheteur sur les PDF : non activé dans cette version (voir docs/SHOP.md).</p>
        </section>
      ) : (
        <p className="mt-6 text-sm text-muted">Enregistrez d&apos;abord le produit, puis ajoutez ses fichiers.</p>
      )}
    </div>
  );
}
