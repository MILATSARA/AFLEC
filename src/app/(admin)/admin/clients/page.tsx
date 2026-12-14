import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { data } = await admin.supabase
    .from("clients")
    .select("id,name,organisation,email,country,created_at,owner_user_id, invoices(status), projects(id)")
    .order("created_at", { ascending: false });
  const clients = data ?? [];

  return (
    <div>
      <h1 className="text-2xl font-bold">Clients ({clients.length})</h1>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3">Client</th>
              <th scope="col" className="pr-3">E-mail</th>
              <th scope="col" className="pr-3">Pays</th>
              <th scope="col" className="pr-3">Projets</th>
              <th scope="col" className="pr-3">Factures à régler</th>
              <th scope="col" className="pr-3">Espace client</th>
              <th scope="col">Depuis</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="border-b border-line">
                <td className="py-2 pr-3">
                  <Link className="underline" href={`/admin/clients/${c.id}`}>{c.name}</Link>
                  {c.organisation ? <span className="block text-muted">{c.organisation}</span> : null}
                </td>
                <td className="pr-3">{c.email}</td>
                <td className="pr-3">{c.country ?? "—"}</td>
                <td className="pr-3">{(c.projects ?? []).length}</td>
                <td className="pr-3">{(c.invoices ?? []).filter((i) => i.status === "emise").length}</td>
                <td className="pr-3">{c.owner_user_id ? "connecté au moins une fois" : "jamais"}</td>
                <td>{formatDate(c.created_at, "fr")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {clients.length === 0 ? <p className="mt-3 text-muted">Aucun client pour le moment.</p> : null}
      </div>
    </div>
  );
}
