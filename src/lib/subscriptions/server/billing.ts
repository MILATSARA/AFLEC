import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendBillingNotices, type BillingResult, type NoticeSummary } from "./notices";

export interface BillingSummary {
  issued: number;
  changes: number;
  lateReports: number;
  notices: NoticeSummary;
}

/**
 * Passage de facturation périodique : factures de la période suivante (J-7), impayé (J+7), suspension (J+15),
 * clôtures et résiliations en fin de période, puis e-mails. Les transitions sont appliquées en base, en une
 * transaction par abonnement ; relancé, le passage n'écrit rien de plus (une seule facture par période, une seule
 * transition par échéance, un seul e-mail par événement). `only` limite le passage à un abonnement.
 */
export async function runSubscriptionBilling(now: Date = new Date(), only?: string): Promise<BillingSummary> {
  const { data, error } = await createAdminClient().rpc("subscription_billing_run", {
    p_now: now.toISOString(),
    p_actor: "cron",
    ...(only ? { p_only: only } : {}),
  });
  if (error || !data) throw new Error("subscription_billing_run failed");
  const result = data as unknown as BillingResult;
  const notices = await sendBillingNotices(result, now);
  return { issued: result.issued.length, changes: result.changes.length, lateReports: result.late_reports.length, notices };
}
