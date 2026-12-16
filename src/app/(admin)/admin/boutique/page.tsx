import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { pickLabel } from "@/lib/i18n-server";
import { formatMoney } from "@/lib/commercial/money";
import { loadAdminProducts } from "@/lib/shop/server/admin";

export const dynamic = "force-dynamic";

const DONE: Record<string, string> = { saved: "Produit enregistré.", removed: "Fichier retiré." };

export default async function AdminShopPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  if (!(await getAdminUser())) redirect("/admin/login");
  const { done } = await searchParams;
  const products = await loadAdminProducts();
  const total = products.reduce((s, p) => s + p.revenueCents, 0);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Boutique : produits numériques</h1>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/admin/boutique/nouveau" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Nouveau produit</Link>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- téléchargement de fichier, pas une page */}
          <a href="/admin/exports/inscriptions" className="rounded border border-ink px-4 py-2 font-semibold">Exporter les inscriptions (CSV)</a>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Les fichiers sont stockés dans un espace privé : ils ne sont jamais servis par une adresse publique. Un acheteur reçoit des liens à durée limitée
        et à nombre de téléchargements limité, dès que son paiement est confirmé. Les forfaits de services se gèrent dans Réglages et les abonnements dans Abonnements.
      </p>
      {done && DONE[done] ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{DONE[done]}</p> : null}

      <p className="mt-4 text-sm">Chiffre d&apos;affaires des produits numériques réglés : <strong>{formatMoney(total, "MGA", "fr")}</strong></p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <caption className="sr-only">Produits numériques</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3">Produit</th>
              <th scope="col" className="py-2 pr-3">Type</th>
              <th scope="col" className="py-2 pr-3">Prix</th>
              <th scope="col" className="py-2 pr-3">Fichiers</th>
              <th scope="col" className="py-2 pr-3">Ventes</th>
              <th scope="col" className="py-2 pr-3">Téléchargements</th>
              <th scope="col" className="py-2 pr-3">Inscriptions</th>
              <th scope="col" className="py-2 pr-3">État</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-b border-line align-top">
                <td className="py-2 pr-3">
                  <Link href={`/admin/boutique/${p.id}`} className="font-semibold underline">{pickLabel(p.title, "fr")}</Link>
                  <br />
                  <span className="text-muted">{p.slug}</span>
                </td>
                <td className="py-2 pr-3">{p.kind === "gratuit" ? "Gratuit" : "Payant"}</td>
                <td className="py-2 pr-3">{p.price_mga ? formatMoney(p.price_mga * 100, "MGA", "fr") : "-"}</td>
                <td className="py-2 pr-3">{p.fileList.length}</td>
                <td className="py-2 pr-3">{p.sales}{p.revenueCents > 0 ? ` (${formatMoney(p.revenueCents, "MGA", "fr")})` : ""}</td>
                <td className="py-2 pr-3">{p.downloads}</td>
                <td className="py-2 pr-3">{p.confirmedSignups} / {p.signups}</td>
                <td className="py-2 pr-3">{p.active ? "En vente" : "Masqué"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">Inscriptions : confirmées / total. Le produit de démonstration est masqué : modifiez-le ou créez vos vrais produits.</p>
    </div>
  );
}
