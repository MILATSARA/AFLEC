"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { toCurrency } from "@/lib/commercial/server/data";
import { parseAmountInput } from "@/lib/payments/schemas";
import { afterPaymentConfirmed, afterPaymentRejected, confirmPayment, rejectPayment } from "@/lib/payments/server/payments";
import { sendDueDigest, sendInvoiceReminders } from "@/lib/payments/server/reminders";

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin.user.email ?? admin.user.id;
}

const uuid = z.uuid();

function back(query: string): never {
  revalidatePath("/admin/paiements");
  redirect(`/admin/paiements?${query}`);
}

/** Valide un paiement après vérification de la réception de l'argent. Le montant peut être corrigé. */
export async function confirmPaymentAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get("paymentId") ?? "");
  if (!uuid.safeParse(id).success) redirect("/admin/paiements");
  if (formData.get("verified") !== "on") back("error=verified");

  const { data: p } = await createAdminClient().from("payments").select("currency").eq("id", id).maybeSingle();
  if (!p) back("error=notfound");
  const raw = String(formData.get("amount") ?? "").trim();
  const cents = raw === "" ? null : parseAmountInput(raw, toCurrency(p.currency));
  if (raw !== "" && cents === null) back("error=amount");

  const r = await confirmPayment(id, cents, actor);
  if (!r.ok) back("error=confirm");
  if (!r.outcome.already) after(() => afterPaymentConfirmed(id, actor));
  const extra = r.outcome.overpaid_cents > 0 ? `&over=${r.outcome.overpaid_cents}` : "";
  back(`done=confirmed${extra}`);
}

const reasonSchema = z.string().trim().max(500);

export async function rejectPaymentAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get("paymentId") ?? "");
  if (!uuid.safeParse(id).success) redirect("/admin/paiements");
  const reason = reasonSchema.safeParse(formData.get("reason"));
  if (!reason.success) back("error=reason");
  const r = await rejectPayment(id, reason.data, actor);
  if (!r.ok) back("error=reject");
  after(() => afterPaymentRejected(id));
  back("done=rejected");
}

/** Lance maintenant les relances de factures et le récapitulatif des échéances (même code que la tâche planifiée). */
export async function runRemindersAction() {
  await requireAdmin();
  const reminders = await sendInvoiceReminders();
  const digest = await sendDueDigest();
  back(`done=reminders&checked=${reminders.checked}&sent=${reminders.sent}&dup=${reminders.duplicates}&failed=${reminders.failed}&lots=${digest.lots}`);
}
