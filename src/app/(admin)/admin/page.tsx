import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";

const STATUSES = ["nouveau", "contacte", "devis_envoye", "gagne", "perdu"] as const;

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { status } = await searchParams;

  let query = admin.supabase
    .from("leads")
    .select("id,created_at,full_name,organisation,sector,service,status")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status && (STATUSES as readonly string[]).includes(status)) query = query.eq("status", status);
  const { data: leads } = await query;

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Demandes</h1>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- téléchargement de fichier, pas une page */}
        <a href="/admin/export" className="text-sm underline">Export CSV</a>
      </div>
      <nav aria-label="Filtre" className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link href="/admin" className="rounded border border-line px-3 py-1">Tous</Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin?status=${s}`} className="rounded border border-line px-3 py-1">{s}</Link>
        ))}
      </nav>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="py-2">Date</th><th>Nom</th><th>Organisation</th><th>Secteur</th><th>Besoin</th><th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {(leads ?? []).map((l) => (
              <tr key={l.id} className="border-b border-line">
                <td className="py-2">{new Date(l.created_at).toLocaleDateString("fr-FR")}</td>
                <td><Link className="underline" href={`/admin/leads/${l.id}`}>{l.full_name}</Link></td>
                <td>{l.organisation ?? "-"}</td>
                <td>{l.sector}</td>
                <td>{l.service}</td>
                <td>{l.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {leads && leads.length === 0 ? <p className="mt-4 text-muted">Aucune demande.</p> : null}
      </div>
    </div>
  );
}
