import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import { OPERATOR_LABELS, type MobileOperator } from "@/lib/payments/config";
import { getPaymentSettings } from "@/lib/payments/server/settings";
import { confirmPaymentAction, rejectPaymentAction, runRemindersAction } from "./actions";

export const dynamic = "force-dynamic";

const METHOD: Record<string, string> = {
  manual_mobile_money: "Mobile money",
  bank_transfer: "Virement",
  admin_entry: "Saisi par l'administrateur",
  mvola_api: "MVola (API)",
  orange_money_web: "Orange Money (web)",
  card_international: "Carte",
};
const STATUS: Record<string, string> = {
  en_attente: "En attente",
  en_verification: "À vérifier",
  confirme: "Confirmé",
  rejete: "Rejeté",
  rembourse: "Remboursé",
};
const ERRORS: Record<string, string> = {
  verified: "Cochez la case : le paiement ne se valide qu'après vérification de la réception de l'argent.",
  amount: "Montant invalide.",
  confirm: "Impossible de valider ce paiement (déjà traité, ou facture non encaissable).",
  reject: "Impossible de rejeter ce paiement.",
  reason: "Motif trop long (500 caractères au plus).",
  notfound: "Paiement introuvable.",
};

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const q = await searchParams;
  const settings = await getPaymentSettings();

  const { data: payments } = await admin.supabase
    .from("payments")
    .select("id,provider,provider_ref,operator,amount_cents,currency,status,payer_note,admin_note,proof_path,created_at,confirmed_at, invoice:invoices(number,total_cents, client:clients(name,email))")
    .order("created_at", { ascending: false })
    .limit(120);
  const pending = (payments ?? []).filter((p) => p.status === "en_verification" || p.status === "en_attente");
  const history = (payments ?? []).filter((p) => p.status !== "en_verification" && p.status !== "en_attente").slice(0, 30);
  const { data: log } = await admin.supabase
    .from("notification_log")
    .select("id,kind,to_email,subject,status,created_at")
    .order("created_at", { ascending: false })
    .limit(15);

  const money = (cents: number, currency: string) => formatMoney(cents, (currency === "EUR" ? "EUR" : "MGA") as Currency, "fr");
  const input = "rounded border border-line bg-white px-3 py-2";

  return (
    <div>
      <h1 className="text-2xl font-bold">Paiements</h1>

      {q.done === "confirmed" ? (
        <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">
          Paiement validé.{q.over ? ` Attention : trop-perçu de ${money(Number(q.over), "MGA")} à régulariser avec le client.` : ""}
        </p>
      ) : null}
      {q.done === "rejected" ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">Paiement rejeté, le client est prévenu.</p> : null}
      {q.done === "reminders" ? (
        <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">
          Relances : {q.checked} facture(s) échue(s) examinée(s), {q.sent} relance(s) traitée(s), {q.dup} déjà envoyée(s), {q.failed} en échec ; {q.lots} lot(s) à surveiller.
        </p>
      ) : null}
      {q.error ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{ERRORS[q.error] ?? "Une erreur est survenue."}</p> : null}

      {settings.emailPreview ? (
        <p className="mt-3 rounded border border-ochre bg-white p-3 text-sm">
          <strong>Mode prévisualisation actif :</strong> aucun e-mail ne part, les envois sont seulement journalisés. Désactivez-le dans les <Link className="underline" href="/admin/reglages">réglages</Link>.
        </p>
      ) : null}

      <section aria-labelledby="pending" className="mt-6">
        <h2 id="pending" className="text-xl font-semibold">À vérifier ({pending.length})</h2>
        {pending.length === 0 ? <p className="mt-2 text-muted">Aucun paiement en attente de vérification.</p> : null}
        <ul className="mt-3 space-y-4">
          {pending.map((p) => (
            <li key={p.id} className="rounded border border-line bg-white p-4">
              <p>
                <strong>{p.invoice?.client?.name}</strong> — facture <strong>{p.invoice?.number}</strong> — {money(p.amount_cents, p.currency)}
              </p>
              <p className="mt-1 text-sm text-muted">
                {METHOD[p.provider] ?? p.provider}
                {p.operator ? ` (${OPERATOR_LABELS[p.operator as MobileOperator] ?? p.operator})` : ""} · référence <span className="font-mono">{p.provider_ref}</span> · déclaré le {formatDate(p.created_at, "fr")}
              </p>
              {p.payer_note ? <p className="mt-1 whitespace-pre-wrap text-sm">« {p.payer_note} »</p> : null}
              {p.proof_path ? <p className="mt-1 text-sm"><a className="underline" href={`/admin/paiements/preuve/${p.id}`}>Voir la capture jointe</a></p> : null}

              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <form action={confirmPaymentAction} className="space-y-2">
                  <input type="hidden" name="paymentId" value={p.id} />
                  <label htmlFor={`amt-${p.id}`} className="text-sm font-semibold">Montant reçu ({p.currency === "EUR" ? "€" : "Ar"})</label>
                  <input id={`amt-${p.id}`} name="amount" inputMode="decimal" defaultValue={String(p.currency === "EUR" ? (p.amount_cents / 100).toFixed(2) : Math.round(p.amount_cents / 100))} className={`block w-40 ${input}`} />
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="verified" className="mt-1" />
                    J&apos;ai vérifié sur le compte que ce montant est bien arrivé, avec cette référence.
                  </label>
                  <button className="min-h-11 rounded bg-ink px-4 py-2 font-semibold text-paper">Valider le paiement</button>
                </form>
                <form action={rejectPaymentAction} className="space-y-2">
                  <input type="hidden" name="paymentId" value={p.id} />
                  <label htmlFor={`rs-${p.id}`} className="text-sm font-semibold">Motif du rejet (transmis au client)</label>
                  <input id={`rs-${p.id}`} name="reason" maxLength={500} className={`block w-full ${input}`} />
                  <button className="min-h-11 rounded border border-ink px-4 py-2 font-semibold">Rejeter</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="history" className="mt-10">
        <h2 id="history" className="text-xl font-semibold">Historique</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line"><th className="py-2 pr-3">Date</th><th className="pr-3">Client</th><th className="pr-3">Facture</th><th className="pr-3">Montant</th><th className="pr-3">Moyen</th><th>Statut</th></tr></thead>
            <tbody>
              {history.map((p) => (
                <tr key={p.id} className="border-b border-line">
                  <td className="py-2 pr-3">{formatDate(p.created_at, "fr")}</td>
                  <td className="pr-3">{p.invoice?.client?.name}</td>
                  <td className="pr-3">{p.invoice?.number}</td>
                  <td className="pr-3">{money(p.amount_cents, p.currency)}</td>
                  <td className="pr-3">{METHOD[p.provider] ?? p.provider}</td>
                  <td>{STATUS[p.status] ?? p.status}{p.status === "rejete" && p.admin_note ? ` (${p.admin_note})` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {history.length === 0 ? <p className="text-muted">Aucun historique.</p> : null}
        </div>
        <p className="mt-3 flex flex-wrap gap-x-5 text-sm">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- téléchargement de fichier, pas une page */}
          <a className="underline" href="/admin/exports/paiements">Exporter les paiements (CSV)</a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- téléchargement de fichier, pas une page */}
          <a className="underline" href="/admin/exports/factures">Exporter les factures (CSV)</a>
        </p>
      </section>

      <section aria-labelledby="reminders" className="mt-10">
        <h2 id="reminders" className="text-xl font-semibold">Relances et e-mails</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Relances courtoises des factures échues (J+1, J+7, J+15, une seule fois chacune) et récapitulatif des lots en retard ou à rendre sous 24 h. La tâche planifiée appelle le même code.
        </p>
        <form action={runRemindersAction} className="mt-3">
          <button className="min-h-11 rounded border border-ink px-4 py-2 font-semibold">Lancer les relances maintenant</button>
        </form>
        <h3 className="mt-5 font-semibold">Derniers e-mails</h3>
        <ul className="mt-2 space-y-1 text-sm">
          {(log ?? []).map((l) => (
            <li key={l.id}>
              {formatDate(l.created_at, "fr")} · <span className="font-mono">{l.kind}</span> → {l.to_email} · {l.subject} · <strong>{l.status}</strong>
            </li>
          ))}
          {(log ?? []).length === 0 ? <li className="text-muted">Aucun e-mail journalisé.</li> : null}
        </ul>
      </section>
    </div>
  );
}
