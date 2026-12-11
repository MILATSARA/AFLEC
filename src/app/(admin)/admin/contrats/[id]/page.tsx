import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/commercial/money";
import { isPastIso } from "@/lib/commercial/clock";
import { pickLabel } from "@/lib/i18n-server";
import type { ContractBody } from "@/lib/commercial/contract";
import { toCurrency } from "@/lib/commercial/server/data";
import {
  confirmDepositAction,
  deliverLotAction,
  issueBalanceAction,
  markInvoicePaidAction,
} from "../actions";

export const dynamic = "force-dynamic";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Indian/Antananarivo", dateStyle: "medium", timeStyle: "short" }) : "-";

const messages: Record<string, string> = {
  "done=deposit": "Acompte confirmé : l'horloge des 5 jours a démarré, le client est prévenu.",
  "done=lot": "Lot marqué livré : le lot suivant (s'il existe) démarre maintenant.",
  "done=balance": "Facture de solde émise.",
  "done=paid": "Facture marquée payée.",
  "error=confirm": "Cochez la case de confirmation.",
  "error=deposit": "Impossible de confirmer l'acompte (contrat non signé ?).",
  "error=lot": "Impossible de marquer ce lot livré (lot non démarré ?).",
  "error=balance": "Impossible d'émettre le solde (acompte non reçu, ou aucun solde à facturer).",
  "error=paid": "Impossible de marquer cette facture payée.",
};

export default async function ContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const flag = sp.done ? `done=${sp.done}` : sp.error ? `error=${sp.error}` : null;

  const db = createAdminClient();
  const { data: c } = await db
    .from("contracts")
    .select(
      "*, client:clients(*), quote:quotes(id,number,total_cents,currency), order:orders(id,number,total_cents,currency,brief,status), lots:contract_lots(*), invoices(*)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!c || !c.client) notFound();

  const body = c.body_snapshot as unknown as ContractBody;
  const src = c.quote ?? c.order;
  const currency = toCurrency(src?.currency ?? "MGA");
  const lots = [...(c.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no);
  const invoices = [...((c as unknown as { invoices?: { id: string; number: string; kind: string; status: string; total_cents: number; paid_at: string | null }[] }).invoices ?? [])];
  const hasBalance = invoices.some((i) => i.kind === "solde" && i.status !== "annulee");
  const { data: trail } = await db
    .from("audit_log")
    .select("id,at,actor,action,entity,meta")
    .in("entity_id", [c.id, ...(c.quote ? [c.quote.id] : []), ...(c.order ? [c.order.id] : []), ...invoices.map((i) => i.id)])
    .order("at", { ascending: false })
    .limit(40);
  const brief = c.order?.brief && typeof c.order.brief === "object" ? (c.order.brief as Record<string, unknown>) : null;

  return (
    <div className="max-w-4xl">
      <Link href="/admin/contrats" className="text-sm underline">← Contrats</Link>
      <h1 className="mt-3 text-2xl font-bold">Contrat {body.reference}</h1>
      <p className="mt-1">
        {c.client.name} ({c.client.email}) · {src ? formatMoney(src.total_cents, currency, "fr") : "-"} · acompte {c.deposit_percent} %
      </p>
      <p className="mt-1 text-sm text-muted">
        {c.status === "signe" ? <>Signé par <strong>{c.signer_name}</strong> le {when(c.signed_at)}.</> : "Contrat non signé."} Gabarit : {c.terms_version}
      </p>
      {c.quote ? <p className="mt-1 text-sm"><Link className="underline" href={`/admin/devis/${c.quote.id}`}>Devis {c.quote.number}</Link></p> : null}

      {flag && messages[flag] ? (
        <p role={flag.startsWith("error") ? "alert" : "status"} className={`mt-4 rounded border bg-white p-3 text-sm ${flag.startsWith("error") ? "border-ochre" : "border-grow"}`}>
          {messages[flag]}
        </p>
      ) : null}

      <h2 className="mt-8 text-lg font-semibold">Documents</h2>
      <ul className="mt-2 space-y-1 text-sm">
        <li><a className="underline" href={`/admin/documents/contrat/${c.id}`} target="_blank" rel="noreferrer">Contrat (PDF)</a></li>
        {invoices.map((i) => (
          <li key={i.id}>
            <a className="underline" href={`/admin/documents/facture/${i.id}`} target="_blank" rel="noreferrer">{i.number}</a> · {i.kind} · {i.status} · {formatMoney(i.total_cents, currency, "fr")}
            {i.status === "emise" && i.kind !== "acompte" ? (
              <form action={markInvoicePaidAction} className="ml-2 inline-flex items-center gap-2">
                <input type="hidden" name="contractId" value={c.id} />
                <input type="hidden" name="invoiceId" value={i.id} />
                <label className="inline-flex items-center gap-1"><input type="checkbox" name="confirm" /> paiement reçu</label>
                <button className="rounded border border-ink px-2 py-0.5">Marquer payée</button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>

      {c.status === "signe" && !c.deposit_received_at ? (
        <form action={confirmDepositAction} className="mt-6 space-y-3 rounded border border-line bg-white p-4">
          <input type="hidden" name="contractId" value={c.id} />
          <h2 className="font-semibold">Confirmer l&apos;acompte</h2>
          <p className="text-sm text-muted">Le contrat est signé. Quand l&apos;acompte est reçu, confirmez-le : l&apos;horloge des {body.deliveryMaxDays} jours démarre et le client est prévenu par e-mail. Vérifiez d&apos;abord que le cadrage ci-dessous est suffisant pour tenir le délai.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" className="mt-1" /> J&apos;ai reçu l&apos;acompte et vérifié le cadrage.</label>
          <button className="rounded bg-ink px-4 py-2 font-semibold text-paper">Confirmer l&apos;acompte et démarrer l&apos;horloge</button>
        </form>
      ) : null}

      <h2 className="mt-8 text-lg font-semibold">Lots et échéances</h2>
      <p className="text-sm text-muted">Départ de l&apos;horloge : {when(c.clock_start_at)}. Chaque lot est limité à {body.deliveryMaxDays} jours.</p>
      <table className="mt-2 w-full text-left text-sm">
        <thead><tr className="border-b border-line"><th className="py-2">Lot</th><th>Contenu</th><th>Délai</th><th>Échéance</th><th>Livré</th><th /></tr></thead>
        <tbody>
          {lots.map((l) => {
            const late = !l.delivered_at && isPastIso(l.due_at);
            return (
              <tr key={l.id} className="border-b border-line">
                <td className="py-2">{l.lot_no}</td>
                <td>{pickLabel(l.label, "fr")}</td>
                <td>{l.delivery_days} j</td>
                <td className={late ? "font-semibold text-red-700" : ""}>{when(l.due_at)}{late ? " (en retard)" : ""}</td>
                <td>{when(l.delivered_at)}</td>
                <td>
                  {l.due_at && !l.delivered_at ? (
                    <form action={deliverLotAction}>
                      <input type="hidden" name="contractId" value={c.id} />
                      <input type="hidden" name="lotId" value={l.id} />
                      <button className="rounded border border-ink px-2 py-1">Marquer livré</button>
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {c.deposit_received_at && !hasBalance ? (
        <form action={issueBalanceAction} className="mt-6">
          <input type="hidden" name="contractId" value={c.id} />
          <button className="rounded border border-ink px-4 py-2 font-semibold">Émettre la facture de solde</button>
        </form>
      ) : null}

      {brief ? (
        <>
          <h2 className="mt-8 text-lg font-semibold">Cadrage fourni par le client</h2>
          <dl className="mt-2 space-y-1 text-sm">
            {Object.entries(brief).map(([k, v]) => (
              <div key={k}><dt className="inline font-semibold">{k} : </dt><dd className="inline whitespace-pre-wrap">{String(v || "-")}</dd></div>
            ))}
          </dl>
        </>
      ) : null}

      <h2 className="mt-8 text-lg font-semibold">Historique</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {(trail ?? []).map((t) => (
          <li key={t.id}>
            {when(t.at)} · {t.actor} · {t.entity} · {t.action}
            {t.meta && typeof t.meta === "object" && "to" in t.meta ? <> → {String((t.meta as Record<string, unknown>).to)}</> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
