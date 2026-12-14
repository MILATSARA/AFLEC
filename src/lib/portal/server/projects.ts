import "server-only";
import { randomUUID } from "node:crypto";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { pickLabel } from "@/lib/i18n-server";
import { toLocale } from "@/lib/commercial/server/data";
import type { ContractBody } from "@/lib/commercial/contract";
import { notify, notifyAdmin } from "@/lib/notify";
import { lotDeliveredMail } from "@/lib/resend/templates-portal";

export const DELIVERABLES_BUCKET = "deliverables";
export const DELIVERABLE_MAX_BYTES = 50 * 1024 * 1024;

/** Nom de fichier sûr pour un chemin de stockage : lettres, chiffres, point, tiret, soulignement. */
export function safeFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "");
  return (base || "fichier").slice(-120);
}

async function lotContext(lotId: string) {
  const { data } = await createAdminClient()
    .from("deliverable_lots")
    .select(
      "id,lot_no,title,status,revision,contract_lot_id, project:projects(id,client_id,title,contract:contracts(body_snapshot), client:clients(name,email))",
    )
    .eq("id", lotId)
    .maybeSingle();
  return data?.project?.client ? data : null;
}

export type ProjectResult = { ok: true } | { ok: false; code: "not_found" | "no_file" | "invalid" | "generic" | "upload" };

/** Étape 1 de l'envoi d'un livrable : un jeton signé permet au navigateur de téléverser sans passer par le serveur. */
export async function prepareDeliverableUpload(
  lotId: string,
  fileName: string,
  size: number,
): Promise<{ ok: true; path: string; token: string } | { ok: false; code: "not_found" | "invalid" | "upload" }> {
  if (!Number.isFinite(size) || size < 1 || size > DELIVERABLE_MAX_BYTES) return { ok: false, code: "invalid" };
  const ctx = await lotContext(lotId);
  if (!ctx?.project) return { ok: false, code: "not_found" };
  const path = `${ctx.project.id}/${lotId}/${randomUUID().slice(0, 8)}-${safeFileName(fileName)}`;
  const { data, error } = await createAdminClient().storage.from(DELIVERABLES_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, code: "upload" };
  return { ok: true, path, token: data.token };
}

/** Étape 2 : enregistre le fichier une fois présent dans le stockage (le chemin doit appartenir à ce lot). */
export async function registerDeliverable(
  lotId: string,
  path: string,
  name: string,
  actor: string,
): Promise<ProjectResult> {
  const ctx = await lotContext(lotId);
  if (!ctx?.project) return { ok: false, code: "not_found" };
  const prefix = `${ctx.project.id}/${lotId}/`;
  if (!path.startsWith(prefix) || path.includes("..")) return { ok: false, code: "invalid" };
  const db = createAdminClient();
  const file = path.slice(prefix.length);
  const { data: found } = await db.storage.from(DELIVERABLES_BUCKET).list(prefix.slice(0, -1), { search: file, limit: 5 });
  const object = (found ?? []).find((o) => o.name === file);
  if (!object) return { ok: false, code: "upload" };
  const size = Number((object.metadata as { size?: number } | null)?.size ?? 0);
  const { error } = await db
    .from("deliverable_files")
    .insert({ lot_id: lotId, storage_path: path, name: name.slice(0, 200) || file, size, uploaded_by: actor });
  return error ? { ok: false, code: "generic" } : { ok: true };
}

export async function deleteDeliverable(fileId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: f } = await db.from("deliverable_files").select("storage_path, lot:deliverable_lots(status)").eq("id", fileId).maybeSingle();
  if (!f) return false;
  // Un lot livré ou validé garde ses fichiers : ce que le client a reçu ne disparaît pas.
  if (f.lot && f.lot.status !== "a_venir" && f.lot.status !== "en_cours" && f.lot.status !== "a_corriger") return false;
  await db.storage.from(DELIVERABLES_BUCKET).remove([f.storage_path]);
  await db.from("deliverable_files").delete().eq("id", fileId);
  return true;
}

/** URL signée de 60 secondes ; l'appelant a déjà vérifié que la personne peut lire ce fichier. */
export async function deliverableSignedUrl(path: string, name: string): Promise<string | null> {
  const { data } = await createAdminClient().storage.from(DELIVERABLES_BUCKET).createSignedUrl(path, 60, { download: name });
  return data?.signedUrl ?? null;
}

/**
 * Livre un lot : horloge (mark_lot_delivered) ou nouvelle remise après correction (redeliver_lot), puis e-mail
 * au client. La remise exige au moins un fichier, sauf dérogation explicite.
 */
export async function deliverLot(lotId: string, actor: string, opts: { requireFiles: boolean }): Promise<ProjectResult> {
  const ctx = await lotContext(lotId);
  if (!ctx) return { ok: false, code: "not_found" };
  const db = createAdminClient();
  if (opts.requireFiles) {
    const { count } = await db.from("deliverable_files").select("id", { count: "exact", head: true }).eq("lot_id", lotId);
    if (!count) return { ok: false, code: "no_file" };
  }
  const revision = ctx.status === "a_corriger" ? ctx.revision + 1 : ctx.revision;
  const { error } =
    ctx.status === "a_corriger"
      ? await db.rpc("redeliver_lot", { p_lot_id: lotId, p_actor: actor })
      : await db.rpc("mark_lot_delivered", { p_lot_id: ctx.contract_lot_id, p_actor: actor });
  if (error) return { ok: false, code: "generic" };
  await db.from("audit_log").insert({ actor, action: "deliver", entity: "deliverable_lots", entity_id: lotId, meta: { revision } });

  const project = ctx.project!;
  const body = project.contract?.body_snapshot as unknown as ContractBody | undefined;
  const locale = toLocale(body?.locale);
  await notify({
    kind: "lot_delivered",
    entityId: lotId,
    level: revision,
    to: project.client!.email,
    locale,
    mail: lotDeliveredMail(locale, {
      name: project.client!.name,
      reference: body?.reference ?? pickLabel(project.title, locale),
      lotNo: ctx.lot_no,
      lotTitle: pickLabel(ctx.title, locale),
      url: `${site.url}/${locale}/espace`,
      revision,
    }),
  });
  return { ok: true };
}

/** Prévient le propriétaire d'une action du client sur un lot (validation ou demande de correction). */
export async function announceClientLotAction(lotId: string, action: "valide" | "a_corriger", feedback?: string) {
  const ctx = await lotContext(lotId);
  if (!ctx?.project?.client) return;
  const name = ctx.project.client.name;
  await notifyAdmin({
    kind: action === "valide" ? "lot_validated" : "lot_correction",
    entityId: lotId,
    level: ctx.revision,
    subject: action === "valide" ? `Lot ${ctx.lot_no} validé par ${name}` : `Correction demandée par ${name} (lot ${ctx.lot_no})`,
    lines: action === "valide" ? [`${name} a validé le lot ${ctx.lot_no}.`] : [`${name} demande une correction du lot ${ctx.lot_no} :`, feedback ?? ""],
    path: `/admin/projets/${ctx.project.id}`,
  });
}
