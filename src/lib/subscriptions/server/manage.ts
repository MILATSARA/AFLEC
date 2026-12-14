import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeFileName } from "@/lib/portal/server/projects";
import { notifyReportDelivered, notifySubscriptionCancel } from "./notices";

export const REPORTS_BUCKET = "reports";
export const REPORT_MAX_BYTES = 50 * 1024 * 1024;

export type CancelOutcome =
  | { ok: true; immediate: boolean; already: boolean; effectiveOn: string | null }
  | { ok: false };

/** Résiliation à tout moment : effective en fin de période payée, ou tout de suite quand rien n'est à honorer. */
export async function cancelSubscription(subscriptionId: string, actor: string): Promise<CancelOutcome> {
  const { data, error } = await createAdminClient().rpc("request_subscription_cancel", { p_sub_id: subscriptionId, p_actor: actor });
  if (error || !data) return { ok: false };
  const r = data as { already: boolean; immediate: boolean; effective_on?: string };
  const effectiveOn = r.immediate ? null : (r.effective_on ?? null);
  if (!r.already) await notifySubscriptionCancel(subscriptionId, effectiveOn);
  return { ok: true, immediate: r.immediate, already: r.already, effectiveOn };
}

export async function reactivateSubscription(subscriptionId: string, actor: string): Promise<boolean> {
  const { error } = await createAdminClient().rpc("reactivate_subscription", { p_sub_id: subscriptionId, p_actor: actor });
  return !error;
}

export type ChangePlanResult = { ok: true; changed: boolean } | { ok: false; code: "unavailable" | "pending" | "generic" };

export async function changePlan(subscriptionId: string, planCode: string, actor: string): Promise<ChangePlanResult> {
  const { data, error } = await createAdminClient().rpc("change_subscription_plan", {
    p_sub_id: subscriptionId,
    p_plan_code: planCode,
    p_actor: actor,
  });
  if (error) {
    if (error.message.includes("paiement en cours")) return { ok: false, code: "pending" };
    if (error.message.includes("impossible") || error.message.includes("indisponible")) return { ok: false, code: "unavailable" };
    return { ok: false, code: "generic" };
  }
  return { ok: true, changed: (data as { changed?: boolean } | null)?.changed === true };
}

// ---------------------------------------------------------------------------
// Rapports mensuels : dépôt direct vers le stockage privé (les fonctions Vercel plafonnent à 4,5 Mo par requête)
// ---------------------------------------------------------------------------

async function reportContext(reportId: string) {
  const { data } = await createAdminClient()
    .from("subscription_reports")
    .select("id,subscription_id,period")
    .eq("id", reportId)
    .maybeSingle();
  return data;
}

export async function prepareReportUpload(
  reportId: string,
  fileName: string,
  size: number,
): Promise<{ ok: true; path: string; token: string } | { ok: false }> {
  if (!Number.isFinite(size) || size < 1 || size > REPORT_MAX_BYTES) return { ok: false };
  const r = await reportContext(reportId);
  if (!r) return { ok: false };
  const path = `${r.subscription_id}/${r.id}/${randomUUID().slice(0, 8)}-${safeFileName(fileName)}`;
  const { data, error } = await createAdminClient().storage.from(REPORTS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false };
  return { ok: true, path, token: data.token };
}

/** Enregistre le rapport une fois téléversé (le chemin doit appartenir à ce rapport) et prévient le client. */
export async function registerReport(reportId: string, path: string, actor: string): Promise<boolean> {
  const r = await reportContext(reportId);
  if (!r) return false;
  const prefix = `${r.subscription_id}/${r.id}/`;
  if (!path.startsWith(prefix) || path.includes("..")) return false;
  const db = createAdminClient();
  const file = path.slice(prefix.length);
  const { data: found } = await db.storage.from(REPORTS_BUCKET).list(prefix.slice(0, -1), { search: file, limit: 5 });
  if (!(found ?? []).some((o) => o.name === file)) return false;
  const { error } = await db.rpc("deliver_subscription_report", { p_report_id: r.id, p_path: path, p_actor: actor });
  if (error) return false;
  await notifyReportDelivered(r.id);
  return true;
}

export async function reportSignedUrl(path: string, name: string): Promise<string | null> {
  const { data } = await createAdminClient().storage.from(REPORTS_BUCKET).createSignedUrl(path, 60, { download: name });
  return data?.signedUrl ?? null;
}
