"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { after } from "next/server";
import { afterPaymentConfirmed, recordAdminPayment } from "@/lib/payments/server/payments";
import { deliverLot } from "@/lib/portal/server/projects";

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin.user.email ?? admin.user.id;
}

const idSchema = z.uuid();

function back(contractId: string, flag: string): never {
  revalidatePath(`/admin/contrats/${contractId}`);
  revalidatePath("/admin/contrats");
  redirect(`/admin/contrats/${contractId}?${flag}`);
}

/**
 * Confirme la réception de l'acompte saisie par l'administrateur (espèces, virement vérifié hors ligne).
 * Elle passe par le même chemin qu'un paiement déclaré : une ligne « payments » trace l'encaissement, la facture
 * d'acompte est soldée, l'horloge des 5 jours démarre (max(signature, acompte)) et le client est prévenu.
 */
export async function confirmDepositAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get("contractId") ?? "");
  if (!idSchema.safeParse(id).success) redirect("/admin/contrats");
  if (formData.get("confirm") !== "on") back(id, "error=confirm");

  const db = createAdminClient();
  const { data: inv } = await db
    .from("invoices")
    .select("id")
    .eq("contract_id", id)
    .eq("kind", "acompte")
    .eq("status", "emise")
    .maybeSingle();
  if (!inv) back(id, "error=deposit");
  const r = await recordAdminPayment(inv.id, actor);
  if (!r.ok) back(id, "error=deposit");
  after(() => afterPaymentConfirmed(r.paymentId, actor));
  back(id, "done=deposit");
}

export async function deliverLotAction(formData: FormData) {
  const actor = await requireAdmin();
  const contractId = String(formData.get("contractId") ?? "");
  const lotId = String(formData.get("lotId") ?? "");
  if (!idSchema.safeParse(contractId).success || !idSchema.safeParse(lotId).success) redirect("/admin/contrats");
  // Le lot de contrat porte l'horloge ; le lot livrable porte l'état côté client et la notification.
  const { data: lot } = await createAdminClient().from("deliverable_lots").select("id").eq("contract_lot_id", lotId).maybeSingle();
  if (!lot) back(contractId, "error=lot");
  const r = await deliverLot(lot.id, actor, { requireFiles: false });
  if (!r.ok) back(contractId, "error=lot");
  back(contractId, "done=lot");
}

export async function issueBalanceAction(formData: FormData) {
  const actor = await requireAdmin();
  const contractId = String(formData.get("contractId") ?? "");
  if (!idSchema.safeParse(contractId).success) redirect("/admin/contrats");
  const { error } = await createAdminClient().rpc("issue_balance_invoice", { p_contract_id: contractId, p_actor: actor });
  if (error) back(contractId, "error=balance");
  back(contractId, "done=balance");
}

export async function markInvoicePaidAction(formData: FormData) {
  const actor = await requireAdmin();
  const contractId = String(formData.get("contractId") ?? "");
  const invoiceId = String(formData.get("invoiceId") ?? "");
  if (!idSchema.safeParse(contractId).success || !idSchema.safeParse(invoiceId).success) redirect("/admin/contrats");
  if (formData.get("confirm") !== "on") back(contractId, "error=confirm");
  const r = await recordAdminPayment(invoiceId, actor);
  if (!r.ok) back(contractId, "error=paid");
  after(() => afterPaymentConfirmed(r.paymentId, actor));
  back(contractId, "done=paid");
}
