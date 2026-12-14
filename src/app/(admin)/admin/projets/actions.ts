"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { toLocale } from "@/lib/commercial/server/data";
import { site } from "@/config/site";
import {
  deleteDeliverable,
  deliverLot,
  prepareDeliverableUpload,
  registerDeliverable,
} from "@/lib/portal/server/projects";
import { newMessageMail } from "@/lib/resend/templates-portal";

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin;
}

const uuid = z.uuid();

function back(projectId: string, flag: string): never {
  revalidatePath(`/admin/projets/${projectId}`);
  revalidatePath("/admin/projets");
  redirect(`/admin/projets/${projectId}?${flag}`);
}

/** Étape 1 du dépôt d'un livrable : jeton de téléversement direct vers le stockage privé. */
export async function prepareUploadAction(lotId: string, fileName: string, size: number) {
  await requireAdmin();
  if (!uuid.safeParse(lotId).success) return { ok: false as const };
  const r = await prepareDeliverableUpload(lotId, String(fileName), Number(size));
  return r.ok ? { ok: true as const, path: r.path, token: r.token } : { ok: false as const };
}

/** Étape 2 : enregistre le fichier une fois téléversé. */
export async function registerUploadAction(lotId: string, path: string, name: string) {
  const admin = await requireAdmin();
  if (!uuid.safeParse(lotId).success) return { ok: false as const };
  const r = await registerDeliverable(lotId, String(path), String(name), admin.user.email ?? admin.user.id);
  return { ok: r.ok };
}

export async function deliverLotAction(formData: FormData) {
  const admin = await requireAdmin();
  const projectId = String(formData.get("projectId") ?? "");
  const lotId = String(formData.get("lotId") ?? "");
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(lotId).success) redirect("/admin/projets");
  if (formData.get("confirm") !== "on") back(projectId, "error=confirm");
  const r = await deliverLot(lotId, admin.user.email ?? admin.user.id, { requireFiles: true });
  if (!r.ok) back(projectId, r.code === "no_file" ? "error=nofile" : "error=deliver");
  back(projectId, "done=delivered");
}

export async function deleteFileAction(formData: FormData) {
  await requireAdmin();
  const projectId = String(formData.get("projectId") ?? "");
  const fileId = String(formData.get("fileId") ?? "");
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(fileId).success) redirect("/admin/projets");
  const ok = await deleteDeliverable(fileId);
  back(projectId, ok ? "done=deleted" : "error=locked");
}

const bodySchema = z.string().trim().min(1).max(4000);

/** Réponse de l'administrateur dans la messagerie du projet ; le client en est prévenu par e-mail. */
export async function replyAction(formData: FormData) {
  const admin = await requireAdmin();
  const projectId = String(formData.get("projectId") ?? "");
  if (!uuid.safeParse(projectId).success) redirect("/admin/projets");
  const body = bodySchema.safeParse(formData.get("body"));
  if (!body.success) back(projectId, "error=body");
  const db = createAdminClient();
  const { data: p } = await db
    .from("projects")
    .select("id, client:clients(name,email), contract:contracts(body_snapshot)")
    .eq("id", projectId)
    .maybeSingle();
  if (!p?.client) back(projectId, "error=body");
  const { data: m, error } = await db
    .from("messages")
    .insert({ project_id: projectId, author_id: admin.user.id, author_kind: "admin", body: body.data })
    .select("id")
    .single();
  if (error || !m) back(projectId, "error=body");
  const locale = toLocale((p.contract?.body_snapshot as { locale?: string } | undefined)?.locale);
  const client = p.client!;
  after(() =>
    notify({
      kind: "admin_message",
      entityId: m.id,
      to: client.email,
      locale,
      mail: newMessageMail(locale, client.name, `${site.url}/${locale}/espace`),
    }),
  );
  back(projectId, "done=reply");
}
