import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { deadlineAlert, daysRemaining } from "@/lib/payments/deadlines";
import type { ContractBody } from "@/lib/commercial/contract";
import { DeliverableUploader } from "@/components/admin/DeliverableUploader";
import { deleteFileAction, deliverLotAction, replyAction } from "../actions";

export const dynamic = "force-dynamic";

const LOT_STATUS: Record<string, string> = {
  a_venir: "À venir",
  en_cours: "En cours",
  livre: "Livré",
  valide: "Validé par le client",
  a_corriger: "Correction demandée",
};
const PROJECT_STATUS: Record<string, string> = {
  en_attente_acompte: "En attente de l'acompte",
  en_cours: "En cours",
  en_revue: "En revue par le client",
  termine: "Terminé",
  suspendu: "Suspendu",
};
const FLASH: Record<string, string> = {
  delivered: "Lot livré, le client est prévenu.",
  deleted: "Fichier supprimé.",
  reply: "Message envoyé.",
};
const ERR: Record<string, string> = {
  confirm: "Cochez la case de confirmation avant de livrer.",
  nofile: "Déposez au moins un fichier avant de livrer ce lot.",
  deliver: "Impossible de livrer ce lot (acompte non confirmé ou lot déjà traité).",
  locked: "Les fichiers d'un lot livré ou validé ne se suppriment pas.",
  body: "Message vide ou trop long.",
};

function fmtSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} Mo`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${bytes} o`;
}

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  const q = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();

  const { data: p } = await admin.supabase
    .from("projects")
    .select(
      `id,title,status,
       client:clients(id,name,email),
       contract:contracts(id,body_snapshot,deposit_received_at,clock_start_at),
       lots:deliverable_lots(id,lot_no,title,status,client_feedback,revision,
         schedule:contract_lots(due_at,delivered_at,delivery_days),
         files:deliverable_files(id,name,size,uploaded_at)),
       messages(id,author_kind,body,created_at)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!p) notFound();
  const now = new Date();
  const body = p.contract?.body_snapshot as unknown as ContractBody | undefined;
  const lots = [...(p.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no);
  const messages = [...(p.messages ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));

  return (
    <div className="max-w-4xl">
      <p><Link className="underline" href="/admin/projets">← Projets et échéances</Link></p>
      <h1 className="mt-2 text-2xl font-bold">{pickLabel(p.title, "fr")}</h1>
      <p className="mt-1 text-sm">
        {p.client?.name} ({p.client?.email}) · <strong>{PROJECT_STATUS[p.status] ?? p.status}</strong>
        {p.contract ? <> · <Link className="underline" href={`/admin/contrats/${p.contract.id}`}>contrat {body?.reference}</Link></> : null}
      </p>
      {p.status === "en_attente_acompte" ? <p className="mt-2 rounded border border-ochre bg-white p-3 text-sm">L&apos;horloge des 5 jours ne démarre qu&apos;à la confirmation de l&apos;acompte (<Link className="underline" href="/admin/paiements">Paiements</Link>).</p> : null}

      {q.done ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">{FLASH[q.done] ?? "Fait."}</p> : null}
      {q.error ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">{ERR[q.error] ?? "Une erreur est survenue."}</p> : null}

      <section aria-labelledby="lots" className="mt-6">
        <h2 id="lots" className="text-xl font-semibold">Lots</h2>
        <ol className="mt-3 space-y-4">
          {lots.map((l) => {
            const due = l.schedule?.due_at ?? null;
            const alert = deadlineAlert({ dueAt: due, deliveredAt: l.schedule?.delivered_at }, now);
            const canDeliver = (l.status === "en_cours" || l.status === "a_corriger") && !!due;
            return (
              <li key={l.id} className={`rounded border bg-white p-4 ${alert === "late" ? "border-red-700" : "border-line"}`}>
                <p className="font-semibold">Lot {l.lot_no} — {pickLabel(l.title, "fr")} · <span className="font-normal">{LOT_STATUS[l.status] ?? l.status}{l.revision > 0 ? ` (remise n° ${l.revision + 1})` : ""}</span></p>
                <p className="mt-1 text-sm">
                  {due ? `Échéance : ${formatDate(due, "fr")}` : "Horloge non démarrée"}
                  {alert === "late" ? <strong className="text-red-700"> — EN RETARD</strong> : null}
                  {alert === "j1" ? <strong> — à rendre {daysRemaining(due!, now) <= 0 ? "aujourd'hui" : "demain"}</strong> : null}
                  {l.schedule?.delivered_at ? ` · livré le ${formatDate(l.schedule.delivered_at, "fr")}` : ""}
                </p>
                {l.status === "a_corriger" && l.client_feedback ? (
                  <p className="mt-2 rounded border border-ochre p-2 text-sm"><strong>Correction demandée :</strong> {l.client_feedback}</p>
                ) : null}

                {(l.files ?? []).length > 0 ? (
                  <ul className="mt-2 space-y-1 text-sm">
                    {l.files!.map((f) => (
                      <li key={f.id} className="flex flex-wrap items-center gap-3">
                        <a className="underline" href={`/admin/projets/fichier/${f.id}`}>{f.name}</a> <span className="text-muted">{fmtSize(f.size)}</span>
                        {l.status === "en_cours" || l.status === "a_corriger" || l.status === "a_venir" ? (
                          <form action={deleteFileAction}>
                            <input type="hidden" name="projectId" value={p.id} />
                            <input type="hidden" name="fileId" value={f.id} />
                            <button className="text-red-700 underline">supprimer</button>
                          </form>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-sm text-muted">Aucun fichier déposé.</p>}

                {l.status !== "valide" && l.status !== "livre" ? <DeliverableUploader lotId={l.id} /> : null}

                {canDeliver ? (
                  <form action={deliverLotAction} className="mt-3 space-y-2">
                    <input type="hidden" name="projectId" value={p.id} />
                    <input type="hidden" name="lotId" value={l.id} />
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name="confirm" className="mt-1" />
                      Je confirme que les fichiers déposés sont complets : le client reçoit un e-mail et peut les télécharger.
                    </label>
                    <button className="min-h-11 rounded bg-ink px-4 py-2 font-semibold text-paper">{l.status === "a_corriger" ? "Remettre le lot corrigé" : "Marquer comme livré"}</button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="messages" className="mt-8">
        <h2 id="messages" className="text-xl font-semibold">Messages</h2>
        {messages.length === 0 ? <p className="mt-2 text-sm text-muted">Aucun message.</p> : (
          <ul className="mt-2 space-y-2">
            {messages.map((m) => (
              <li key={m.id} className={`rounded p-2 text-sm ${m.author_kind === "client" ? "border border-line bg-white" : "bg-paper"}`}>
                <strong>{m.author_kind === "client" ? p.client?.name : "AFLEC"}</strong> <span className="text-muted">· {formatDate(m.created_at, "fr")}</span>
                <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form action={replyAction} className="mt-3 max-w-xl space-y-2">
          <input type="hidden" name="projectId" value={p.id} />
          <label htmlFor="reply" className="text-sm font-semibold">Répondre au client</label>
          <textarea id="reply" name="body" rows={3} required maxLength={4000} className="block w-full rounded border border-line bg-white px-3 py-2" />
          <button className="min-h-11 rounded border border-ink px-4 py-2 font-semibold">Envoyer</button>
        </form>
      </section>
    </div>
  );
}
