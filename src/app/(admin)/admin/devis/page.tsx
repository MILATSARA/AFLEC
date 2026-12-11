import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TERMS_VERSION } from "@/lib/commercial/contract";
import { effectiveQuoteStatus, type QuoteStatus } from "@/lib/commercial/quote";
import { formatMoney } from "@/lib/commercial/money";
import { toCurrency } from "@/lib/commercial/server/data";

export const dynamic = "force-dynamic";

const statusLabel: Record<QuoteStatus, string> = {
  brouillon: "Brouillon",
  envoye: "Envoyé",
  accepte: "Accepté",
  refuse: "Refusé",
  expire: "Expiré",
};

export default async function QuotesPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const db = createAdminClient();
  await db.rpc("expire_quotes");
  const { data: quotes } = await db
    .from("quotes")
    .select("id,number,status,currency,total_cents,valid_until,created_at,client:clients(name,email)")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Devis</h1>
        <Link href="/admin/devis/nouveau" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Nouveau devis</Link>
      </div>
      {TERMS_VERSION.includes("TODO_CONTENU") ? (
        <p role="note" className="mt-4 rounded border border-ochre bg-white p-3 text-sm">
          Le gabarit de contrat ({TERMS_VERSION}) contient des clauses <strong>TODO_CONTENU</strong> : faites-le valider par un juriste avant de
          faire signer un vrai client.
        </p>
      ) : null}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="py-2">Numéro</th><th>Client</th><th>Statut</th><th>Total</th><th>Valable jusqu&apos;au</th>
            </tr>
          </thead>
          <tbody>
            {(quotes ?? []).map((q) => (
              <tr key={q.id} className="border-b border-line">
                <td className="py-2"><Link className="underline" href={`/admin/devis/${q.id}`}>{q.number}</Link></td>
                <td>{q.client?.name ?? "-"}</td>
                <td>{statusLabel[effectiveQuoteStatus(q.status as QuoteStatus, q.valid_until)]}</td>
                <td>{formatMoney(q.total_cents, toCurrency(q.currency), "fr")}</td>
                <td>{q.valid_until ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {quotes && quotes.length === 0 ? <p className="mt-4 text-muted">Aucun devis. Créez-en un depuis une demande ou directement.</p> : null}
      </div>
    </div>
  );
}
