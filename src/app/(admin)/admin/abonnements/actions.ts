"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { planAdminSchema } from "@/lib/subscriptions/schemas";
import { runSubscriptionBilling } from "@/lib/subscriptions/server/billing";
import { cancelSubscription, prepareReportUpload, registerReport } from "@/lib/subscriptions/server/manage";

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin.user.email ?? admin.user.id;
}

const uuid = z.uuid();

function back(query: string): never {
  revalidatePath("/admin/abonnements");
  redirect(`/admin/abonnements?${query}`);
}

/** Lance maintenant le passage de facturation (même code que la tâche planifiée) ; idempotent. */
export async function runBillingAction() {
  await requireAdmin();
  try {
    const r = await runSubscriptionBilling();
    back(`done=billing&issued=${r.issued}&changes=${r.changes}&late=${r.lateReports}`);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirection interne de Next.js
    back("error=billing");
  }
}

export async function adminCancelAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get("subscriptionId") ?? "");
  if (!uuid.safeParse(id).success) redirect("/admin/abonnements");
  if (formData.get("confirm") !== "on") back("error=confirm");
  const r = await cancelSubscription(id, actor);
  if (!r.ok) back("error=cancel");
  back(`done=${r.immediate ? "cancelled" : "cancel_requested"}`);
}

/** Étape 1 du dépôt d'un rapport : jeton de téléversement direct vers le stockage privé. */
export async function prepareReportUploadAction(reportId: string, fileName: string, size: number) {
  await requireAdmin();
  if (!uuid.safeParse(reportId).success) return { ok: false as const };
  const r = await prepareReportUpload(reportId, String(fileName), Number(size));
  return r.ok ? { ok: true as const, path: r.path, token: r.token } : { ok: false as const };
}

/** Étape 2 : enregistre le rapport déposé et prévient le client. */
export async function registerReportAction(reportId: string, path: string) {
  const actor = await requireAdmin();
  if (!uuid.safeParse(reportId).success) return { ok: false as const };
  return { ok: await registerReport(reportId, String(path), actor) };
}

const lines = (raw: FormDataEntryValue | null) =>
  String(raw ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const text = (formData: FormData, k: string) => String(formData.get(k) ?? "");

function parsePlan(formData: FormData) {
  const eur = text(formData, "priceEur").trim();
  return planAdminSchema.safeParse({
    name: { fr: text(formData, "name_fr"), en: text(formData, "name_en"), mg: text(formData, "name_mg") },
    description: { fr: text(formData, "description_fr"), en: text(formData, "description_en"), mg: text(formData, "description_mg") },
    included: { fr: lines(formData.get("included_fr")), en: lines(formData.get("included_en")), mg: lines(formData.get("included_mg")) },
    priceMga: Number(text(formData, "priceMga")),
    priceEurCents: eur === "" ? null : Math.round(Number(eur) * 100),
    interval: text(formData, "interval"),
    active: formData.get("active") === "on",
  });
}

/**
 * Crée ou met à jour une formule. Les prix sont des hypothèses modifiables : un changement n'affecte que les
 * nouvelles souscriptions et les changements de formule ; les abonnements en cours gardent leur prix.
 */
export async function savePlanAction(formData: FormData) {
  await requireAdmin();
  const id = text(formData, "planId");
  const parsed = parsePlan(formData);
  if (!parsed.success) back("error=plan");
  const p = parsed.data;
  const row = {
    name: p.name,
    description: p.description,
    included: p.included,
    price_mga: p.priceMga,
    price_eur_cents: p.priceEurCents,
    interval: p.interval,
    active: p.active,
  };
  const db = createAdminClient();
  if (id) {
    if (!uuid.safeParse(id).success) back("error=plan");
    const { error } = await db.from("plans").update(row).eq("id", id);
    if (error) back("error=plan");
  } else {
    const code = z.string().regex(/^[a-z0-9-]{2,40}$/).safeParse(text(formData, "code"));
    if (!code.success) back("error=code");
    const { error } = await db.from("plans").insert({ ...row, code: code.data });
    if (error) back("error=code");
  }
  back("done=plan");
}
