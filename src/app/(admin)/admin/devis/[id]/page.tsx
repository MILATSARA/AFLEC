import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { lineTotal, formatMoney } from "@/lib/commercial/money";
import { effectiveQuoteStatus, type QuoteStatus } from "@/lib/commercial/quote";
import { getQuoteBundle, toCurrency, toLocale } from "@/lib/commercial/server/data";
import { loadCatalog } from "@/lib/commercial/server/catalog";
import { QuoteForm } from "@/components/admin/QuoteForm";
import { SendQuoteForm } from "@/components/admin/SendQuoteForm";

export const dynamic = "force-dynamic";

const statusLabel: Record<QuoteStatus, string> = {
  brouillon: "Brouillon",
  envoye: "Envoyé : en attente de réponse du client",
  accepte: "Accepté",
  refuse: "Refusé",
  expire: "Expiré",
};

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = createAdminClient();
  await db.rpc("expire_quotes");
  const b = await getQuoteBundle(id);
  if (!b) notFound();

  const status = effectiveQuoteStatus(b.quote.status as QuoteStatus, b.quote.valid_until);
  const currency = toCurrency(b.quote.currency);
  const locale = toLocale(b.quote.locale);
  const { data: trail } = await db
    .from("audit_log")
    .select("id,at,actor,action,meta")
    .eq("entity", "quotes")
    .eq("entity_id", id)
    .order("at", { ascending: false })
    .limit(30);
  const notes = b.quote.notes && typeof b.quote.notes === "object" ? String((b.quote.notes as Record<string, unknown>).text ?? "") : "";

  return (
    <div className="max-w-4xl">
      <Link href="/admin/devis" className="text-sm underline">← Devis</Link>
      <h1 className="mt-3 text-2xl font-bold">Devis {b.quote.number}</h1>
      <p className="mt-1">
        <strong>{statusLabel[status]}</strong> · {b.client.name} ({b.client.email}) · {formatMoney(b.quote.total_cents, currency, "fr")}
        {b.quote.valid_until ? <> · valable jusqu&apos;au {formatDate(b.quote.valid_until, "fr")}</> : null}
      </p>
      {b.quote.lead_id ? <p className="mt-1 text-sm"><Link className="underline" href={`/admin/leads/${b.quote.lead_id}`}>Demande d&apos;origine</Link></p> : null}
      <p className="mt-3 flex flex-wrap gap-4 text-sm">
        <a className="underline" href={`/admin/documents/devis/${id}`} target="_blank" rel="noreferrer">Aperçu PDF</a>
        {b.contract ? <Link className="underline" href={`/admin/contrats/${b.contract.id}`}>Contrat et suivi</Link> : null}
      </p>

      {b.quote.status === "refuse" ? (
        <p className="mt-4 rounded border border-line bg-white p-3 text-sm">Refusé{b.quote.refusal_reason ? <> : « {b.quote.refusal_reason} »</> : " (sans motif)"}.</p>
      ) : null}

      {b.quote.status === "brouillon" ? (
        <div className="mt-6 space-y-8">
          <QuoteForm
            catalog={await loadCatalog()}
            defaults={{
              id,
              leadId: b.quote.lead_id ?? undefined,
              clientName: b.client.name,
              clientEmail: b.client.email,
              clientOrganisation: b.client.organisation ?? "",
              clientPhone: b.client.phone ?? "",
              clientCountry: b.client.country ?? "",
              currency,
              locale,
              validUntil: b.quote.valid_until ?? "",
              notes,
              lines: b.items.map((i) => ({
                serviceCode: null,
                labelFr: pickLabel(i.label, "fr"),
                labelEn: String((i.label as Record<string, unknown>)?.en ?? ""),
                labelMg: String((i.label as Record<string, unknown>)?.mg ?? ""),
                qty: Number(i.qty),
                unitPrice: i.unit_price_cents / 100,
                lotNo: i.lot_no,
                deliveryDays: i.delivery_days,
              })),
            }}
          />
          <SendQuoteForm id={id} email={b.client.email} mode="send" />
        </div>
      ) : (
        <>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line"><th className="py-2">Lot</th><th>Ligne</th><th>Qté</th><th>Prix unitaire</th><th>Délai</th><th className="text-right">Montant</th></tr>
              </thead>
              <tbody>
                {b.items.map((i) => (
                  <tr key={i.id} className="border-b border-line">
                    <td className="py-2">{i.lot_no}</td>
                    <td>{pickLabel(i.label, "fr")}</td>
                    <td>{String(i.qty)}</td>
                    <td>{formatMoney(i.unit_price_cents, currency, "fr")}</td>
                    <td>{i.delivery_days} j</td>
                    <td className="text-right">{formatMoney(lineTotal(Number(i.qty), i.unit_price_cents), currency, "fr")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {notes ? <p className="mt-3 whitespace-pre-wrap rounded border border-line bg-white p-3 text-sm">{notes}</p> : null}
          {status === "envoye" ? (
            <div className="mt-6">
              <SendQuoteForm id={id} email={b.client.email} mode="resend" />
            </div>
          ) : null}
        </>
      )}

      <h2 className="mt-10 text-lg font-semibold">Historique</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {(trail ?? []).map((t) => (
          <li key={t.id}>
            {new Date(t.at).toLocaleString("fr-FR", { timeZone: "Indian/Antananarivo" })} · {t.actor} · {t.action}
            {t.meta && typeof t.meta === "object" && "to" in t.meta ? <> → {String((t.meta as Record<string, unknown>).to)}</> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
