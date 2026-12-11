import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/commercial/money";
import { isPastIso } from "@/lib/commercial/clock";
import { toCurrency } from "@/lib/commercial/server/data";

export const dynamic = "force-dynamic";

const contractLabel: Record<string, string> = { brouillon: "Brouillon", envoye: "À signer", signe: "Signé", annule: "Annulé" };

export default async function ContractsPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { data } = await createAdminClient()
    .from("contracts")
    .select(
      "id,status,created_at,deposit_received_at,clock_start_at,quote:quotes(number,total_cents,currency),order:orders(number,total_cents,currency),client:clients(name),lots:contract_lots(lot_no,due_at,delivered_at)",
    )
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <div>
      <h1 className="text-2xl font-bold">Contrats et projets</h1>
      <p className="mt-2 text-sm text-muted">Devis acceptés et commandes directes. L&apos;horloge des 5 jours démarre quand vous confirmez l&apos;acompte d&apos;un contrat signé.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="py-2">Référence</th><th>Client</th><th>Contrat</th><th>Acompte</th><th>Lots livrés</th><th>Prochaine échéance</th><th>Total</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((c) => {
              const src = c.quote ?? c.order;
              const lots = c.lots ?? [];
              const open = lots.filter((l) => l.due_at && !l.delivered_at).sort((a, b) => a.due_at!.localeCompare(b.due_at!))[0];
              const late = isPastIso(open?.due_at);
              return (
                <tr key={c.id} className="border-b border-line">
                  <td className="py-2"><Link className="underline" href={`/admin/contrats/${c.id}`}>{c.quote?.number ?? c.order?.number ?? c.id.slice(0, 8)}</Link></td>
                  <td>{c.client?.name ?? "-"}</td>
                  <td>{contractLabel[c.status] ?? c.status}</td>
                  <td>{c.deposit_received_at ? "Reçu" : c.status === "signe" ? "À confirmer" : "-"}</td>
                  <td>{lots.filter((l) => l.delivered_at).length} / {lots.length}</td>
                  <td className={late ? "font-semibold text-red-700" : ""}>
                    {open?.due_at ? `${new Date(open.due_at).toLocaleDateString("fr-FR", { timeZone: "Indian/Antananarivo" })}${late ? " (en retard)" : ""}` : "-"}
                  </td>
                  <td>{src ? formatMoney(src.total_cents, toCurrency(src.currency), "fr") : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {data && data.length === 0 ? <p className="mt-4 text-muted">Aucun contrat pour le moment.</p> : null}
      </div>
    </div>
  );
}
