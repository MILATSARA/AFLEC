import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { loadAdminLots } from "@/lib/portal/server/admin-projects";

export const dynamic = "force-dynamic";

const LOT_STATUS: Record<string, string> = {
  a_venir: "À venir",
  en_cours: "En cours",
  livre: "Livré",
  valide: "Validé",
  a_corriger: "Correction demandée",
};

export default async function ProjectsPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const lots = await loadAdminLots(admin.supabase);
  const open = lots.filter((l) => l.alert !== "delivered" || l.status === "livre" || l.status === "a_corriger");
  const late = open.filter((l) => l.alert === "late").length;
  const soon = open.filter((l) => l.alert === "j1").length;

  return (
    <div>
      <h1 className="text-2xl font-bold">Projets et échéances</h1>
      <p className="mt-2 text-sm">
        <strong className={late ? "text-red-700" : ""}>{late} lot(s) en retard</strong> · {soon} à rendre aujourd&apos;hui ou demain (J-1).
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="py-2 pr-3">Échéance</th>
              <th scope="col" className="pr-3">Client</th>
              <th scope="col" className="pr-3">Projet</th>
              <th scope="col" className="pr-3">Lot</th>
              <th scope="col" className="pr-3">État</th>
              <th scope="col">Fichiers</th>
            </tr>
          </thead>
          <tbody>
            {open.map((l) => (
              <tr key={l.id} className={`border-b border-line align-top ${l.alert === "late" ? "bg-red-50" : l.alert === "j1" ? "bg-ochre/20" : ""}`}>
                <td className="py-2 pr-3">
                  {l.dueAt ? formatDate(l.dueAt, "fr") : "—"}
                  {l.alert === "late" ? <strong className="block text-red-700">EN RETARD</strong> : null}
                  {l.alert === "j1" ? <strong className="block">{l.daysLeft !== null && l.daysLeft <= 0 ? "Aujourd'hui" : "Demain (J-1)"}</strong> : null}
                  {l.alert === "ok" && l.daysLeft !== null ? <span className="block text-muted">dans {l.daysLeft} j</span> : null}
                  {l.alert === "waiting" ? <span className="block text-muted">horloge non démarrée</span> : null}
                </td>
                <td className="pr-3">{l.client}</td>
                <td className="pr-3"><Link className="underline" href={`/admin/projets/${l.projectId}`}>{l.reference || "Projet"}</Link></td>
                <td className="pr-3">{l.lotNo} — {l.title}</td>
                <td className="pr-3">{LOT_STATUS[l.status] ?? l.status}</td>
                <td>{l.fileCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {open.length === 0 ? <p className="mt-3 text-muted">Aucun lot en cours. Les projets apparaissent ici dès la signature d&apos;un contrat.</p> : null}
      </div>
    </div>
  );
}
