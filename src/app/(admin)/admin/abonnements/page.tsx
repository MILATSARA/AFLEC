import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { loadAdminOverview, type PlanRow } from "@/lib/subscriptions/server/data";
import { reportAlert } from "@/lib/subscriptions/periods";
import { formatPeriodLabel, pickList, pickText } from "@/lib/subscriptions/format";
import { ReportUploader } from "@/components/admin/ReportUploader";
import { SubmitButton } from "@/components/SubmitButton";
import { adminCancelAction, runBillingAction, savePlanAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  en_attente: "En attente du 1er paiement",
  essai: "Essai",
  active: "Actif",
  impayee: "Impayé",
  suspendue: "Suspendu",
  resiliee: "Résilié",
};
const INTERVAL: Record<string, string> = { mois: "mois", trimestre: "trimestre", an: "an" };
const ERRORS: Record<string, string> = {
  billing: "Le passage de facturation a échoué. Réessayez ; rien n'a été dupliqué.",
  confirm: "Cochez la case pour confirmer la résiliation.",
  cancel: "Impossible de résilier cet abonnement.",
  plan: "Formule invalide : vérifiez les champs (nom en français, prix en Ariary entiers).",
  code: "Code de formule invalide ou déjà utilisé (lettres minuscules, chiffres et tirets).",
};
const DONE: Record<string, string> = {
  plan: "Formule enregistrée.",
  cancelled: "Abonnement résilié.",
  cancel_requested: "Résiliation enregistrée (effective en fin de période).",
};

const input = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";

function PlanForm({ plan }: { plan?: PlanRow }) {
  const v = (k: "name" | "description", l: "fr" | "en" | "mg") => (plan ? pickText(plan[k], l) : "");
  const inc = (l: "fr" | "en" | "mg") => (plan ? pickList(plan.included, l).join("\n") : "");
  const id = plan?.id ?? "new";
  return (
    <form action={savePlanAction} className="space-y-3 rounded border border-line bg-white p-4">
      <input type="hidden" name="planId" value={plan?.id ?? ""} />
      <h3 className="text-lg font-semibold">{plan ? `Formule « ${plan.code} »` : "Nouvelle formule"}</h3>
      {!plan ? (
        <div>
          <label htmlFor={`code-${id}`}>Code (minuscules, chiffres, tirets)</label>
          <input id={`code-${id}`} name="code" required pattern="[a-z0-9\-]{2,40}" className={input} />
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        {(["fr", "en", "mg"] as const).map((l) => (
          <div key={l}>
            <label htmlFor={`name-${l}-${id}`}>Nom ({l}){l === "mg" ? " — brouillon à relire" : ""}</label>
            <input id={`name-${l}-${id}`} name={`name_${l}`} defaultValue={v("name", l)} required={l === "fr"} className={input} />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {(["fr", "en", "mg"] as const).map((l) => (
          <div key={l}>
            <label htmlFor={`desc-${l}-${id}`}>Description ({l})</label>
            <textarea id={`desc-${l}-${id}`} name={`description_${l}`} defaultValue={v("description", l)} rows={3} className={input} />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {(["fr", "en", "mg"] as const).map((l) => (
          <div key={l}>
            <label htmlFor={`inc-${l}-${id}`}>Inclus ({l}), une ligne par élément</label>
            <textarea id={`inc-${l}-${id}`} name={`included_${l}`} defaultValue={inc(l)} rows={5} className={input} />
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`price-${id}`}>Prix en Ariary (entier)</label>
          <input id={`price-${id}`} name="priceMga" type="number" min={0} step={1} required defaultValue={plan?.price_mga ?? 150000} className={input} />
        </div>
        <div>
          <label htmlFor={`eur-${id}`}>Prix en euros (facultatif)</label>
          <input id={`eur-${id}`} name="priceEur" type="number" min={0} step="0.01" defaultValue={plan?.price_eur_cents != null ? plan.price_eur_cents / 100 : ""} className={input} />
        </div>
        <div>
          <label htmlFor={`interval-${id}`}>Périodicité</label>
          <select id={`interval-${id}`} name="interval" defaultValue={plan?.interval ?? "mois"} className={input}>
            <option value="mois">Mensuelle</option>
            <option value="trimestre">Trimestrielle</option>
            <option value="an">Annuelle</option>
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={plan?.active ?? true} className="h-5 w-5" /> Formule proposée au public
      </label>
      <p className="text-sm text-muted">Un changement de prix n&apos;affecte que les nouvelles souscriptions et les changements de formule : les abonnements en cours gardent leur prix.</p>
      <SubmitButton>Enregistrer la formule</SubmitButton>
    </form>
  );
}

export default async function SubscriptionsAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const q = await searchParams;
  const o = await loadAdminOverview();
  const now = new Date();
  const mga = (cents: number) => formatMoney(cents, "MGA", "fr");
  const money = (cents: number, currency: string) => formatMoney(cents, (currency === "EUR" ? "EUR" : "MGA") as Currency, "fr");

  const unpaid = o.subscriptions.filter((s) => s.status === "impayee" || s.status === "suspendue");
  const waiting = o.subscriptions.filter((s) => s.status === "en_attente" || s.status === "essai");
  const pendingReports = o.reports.filter((r) => !r.deliveredAt).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const lateReports = pendingReports.filter((r) => reportAlert({ dueAt: r.dueAt, deliveredAt: r.deliveredAt }, now) === "late");
  const delivered = o.reports.filter((r) => r.deliveredAt).slice(0, 20);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Abonnements</h1>
        <form action={runBillingAction}>
          <SubmitButton pendingLabel="Passage en cours…" className="rounded border border-ink px-4 py-2 font-semibold">Lancer la facturation maintenant</SubmitButton>
        </form>
      </div>

      {q.error && ERRORS[q.error] ? <p role="alert" className="rounded border border-ochre bg-white p-3">{ERRORS[q.error]}</p> : null}
      {q.done === "billing" ? (
        <p role="status" className="rounded border border-grow bg-white p-3">
          Passage terminé : {q.issued ?? "0"} facture(s) émise(s), {q.changes ?? "0"} changement(s) d&apos;état, {q.late ?? "0"} rapport(s) en retard.
        </p>
      ) : q.done && DONE[q.done] ? (
        <p role="status" className="rounded border border-grow bg-white p-3">{DONE[q.done]}</p>
      ) : null}

      <section aria-labelledby="mrr">
        <h2 id="mrr" className="text-xl font-semibold">Revenu récurrent mensuel (MRR)</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded border border-line bg-white p-4">
            <dt className="text-sm text-muted">MRR actif ({o.mrr.activeCount})</dt>
            <dd className="text-2xl font-bold">{mga(o.mrr.activeCents)}</dd>
          </div>
          <div className="rounded border border-ochre bg-white p-4">
            <dt className="text-sm text-muted">À risque : impayés ({o.mrr.atRiskCount})</dt>
            <dd className="text-2xl font-bold">{mga(o.mrr.atRiskCents)}</dd>
          </div>
          <div className="rounded border border-line bg-white p-4">
            <dt className="text-sm text-muted">Suspendus (exclus du MRR)</dt>
            <dd className="text-2xl font-bold">{o.mrr.suspendedCount}</dd>
          </div>
        </dl>
        <p className="mt-2 text-sm text-muted">Seuls les abonnements « actifs » comptent dans le MRR (équivalent mensuel, en Ariary).</p>
      </section>

      <section aria-labelledby="late">
        <h2 id="late" className="text-xl font-semibold">Rapports à remettre</h2>
        {lateReports.length > 0 ? (
          <p role="alert" className="mt-2 rounded border border-red-700 bg-white p-3 font-semibold text-red-700">
            {lateReports.length} rapport(s) en retard : plus de {DELIVERY_MAX_DAYS} jours après le début de la période.
          </p>
        ) : null}
        {pendingReports.length === 0 ? <p className="mt-2 text-muted">Aucun rapport en attente.</p> : (
          <ul className="mt-3 space-y-3">
            {pendingReports.map((r) => {
              const alert = reportAlert({ dueAt: r.dueAt, deliveredAt: r.deliveredAt }, now);
              return (
                <li key={r.id} className="rounded border border-line bg-white p-3">
                  <p>
                    <strong>{r.subscriptionNumber}</strong> · {r.clientName} · {formatPeriodLabel(r.period, "fr")} ·{" "}
                    <span className={alert === "late" ? "font-semibold text-red-700" : alert === "due_soon" ? "inline-block rounded bg-ochre/30 px-1 font-semibold" : "text-muted"}>
                      {alert === "late" ? "EN RETARD, " : ""}à remettre avant le {formatDate(r.dueAt, "fr")}
                    </span>
                  </p>
                  <ReportUploader reportId={r.id} />
                </li>
              );
            })}
          </ul>
        )}
        {delivered.length > 0 ? (
          <details className="mt-3">
            <summary className="cursor-pointer py-2 font-semibold">Rapports remis ({delivered.length} derniers)</summary>
            <ul className="mt-2 space-y-3 text-sm">
              {delivered.map((r) => (
                <li key={r.id}>
                  {r.subscriptionNumber} · {r.clientName} · {formatPeriodLabel(r.period, "fr")} · remis le {formatDate(r.deliveredAt!, "fr")}
                  <ReportUploader reportId={r.id} replace />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="unpaid">
        <h2 id="unpaid" className="text-xl font-semibold">Impayés et suspensions</h2>
        {unpaid.length === 0 ? <p className="mt-2 text-muted">Aucun impayé.</p> : (
          <ul className="mt-3 space-y-2">
            {unpaid.map((s) => (
              <li key={s.id} className="rounded border border-ochre bg-white p-3">
                <strong>{s.number}</strong> · {s.clientName} ({s.clientEmail}) · <strong>{STATUS[s.status]}</strong>
                {s.openInvoice ? <> · facture {s.openInvoice.number} de {money(s.openInvoice.totalCents, s.currency)} échue le {s.openInvoice.dueDate ? formatDate(s.openInvoice.dueDate, "fr") : "?"}</> : null}
                {s.pendingPayment ? <> · <em>paiement à vérifier</em> (<Link className="underline" href="/admin/paiements">Paiements</Link>)</> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="all">
        <h2 id="all" className="text-xl font-semibold">Tous les abonnements ({o.subscriptions.length})</h2>
        {waiting.length > 0 ? <p className="mt-1 text-sm text-muted">{waiting.length} en attente de premier paiement ou en essai.</p> : null}
        {o.subscriptions.length === 0 ? <p className="mt-2 text-muted">Aucun abonnement pour le moment.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <caption className="sr-only">Liste des abonnements</caption>
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="py-2 pr-3">Numéro</th>
                  <th scope="col" className="pr-3">Client</th>
                  <th scope="col" className="pr-3">Formule</th>
                  <th scope="col" className="pr-3">État</th>
                  <th scope="col" className="pr-3">Prix</th>
                  <th scope="col" className="pr-3">Fin de période</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {o.subscriptions.map((s) => (
                  <tr key={s.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3">{s.number}</td>
                    <td className="pr-3">{s.clientName}<br /><span className="text-muted">{s.clientEmail}</span></td>
                    <td className="pr-3">{s.planName}</td>
                    <td className="pr-3">{STATUS[s.status]}{s.cancelAtPeriodEnd ? " (résiliation demandée)" : ""}</td>
                    <td className="pr-3">{money(s.priceCents, s.currency)} / {INTERVAL[s.planInterval]}</td>
                    <td className="pr-3">{s.periodEnd ? formatDate(s.periodEnd, "fr") : "—"}</td>
                    <td>
                      {s.status !== "resiliee" && !s.cancelAtPeriodEnd ? (
                        <details>
                          <summary className="min-h-11 cursor-pointer py-2 underline">Résilier</summary>
                          <form action={adminCancelAction} className="space-y-2">
                            <input type="hidden" name="subscriptionId" value={s.id} />
                            <label className="flex items-start gap-2">
                              <input type="checkbox" name="confirm" className="mt-1 h-5 w-5" /> Je confirme (sans pénalité ; le client est prévenu par e-mail)
                            </label>
                            <SubmitButton className="rounded border border-ink px-4 py-2 font-semibold">Confirmer la résiliation</SubmitButton>
                          </form>
                        </details>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="plans">
        <h2 id="plans" className="text-xl font-semibold">Formules</h2>
        <p className="mt-1 text-sm text-muted">Les prix sont des hypothèses de départ, à valider. Les textes malagasy sont des brouillons à faire relire.</p>
        <div className="mt-3 space-y-4">
          {o.plans.map((p) => <PlanForm key={p.id} plan={p} />)}
          <PlanForm />
        </div>
      </section>
    </div>
  );
}
