"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { site } from "@/config/site";
import { getAdminUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { sendMail } from "@/lib/resend/send";
import { depositReceivedMail } from "@/lib/resend/templates-commercial";
import type { ContractBody } from "@/lib/commercial/contract";
import { orderTokenFor } from "@/lib/commercial/server/orders";
import { orderUrl } from "@/lib/commercial/order";
import { audit } from "@/lib/commercial/server/quotes";
import { toLocale } from "@/lib/commercial/server/data";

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
 * Confirme la réception de l'acompte : l'horloge des 5 jours démarre (max(signature, acompte)).
 * Action volontaire de l'administrateur après vérification du cadrage.
 */
export async function confirmDepositAction(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get("contractId") ?? "");
  if (!idSchema.safeParse(id).success) redirect("/admin/contrats");
  if (formData.get("confirm") !== "on") back(id, "error=confirm");

  const db = createAdminClient();
  const { error } = await db.rpc("mark_deposit_received", { p_contract_id: id, p_actor: actor });
  if (error) back(id, "error=deposit");

  const { data: c } = await db
    .from("contracts")
    .select("body_snapshot, order:orders(idempotency_key), lots:contract_lots(lot_no,due_at), client:clients(name,email)")
    .eq("id", id)
    .maybeSingle();
  if (c?.client) {
    const body = c.body_snapshot as unknown as ContractBody;
    const locale = toLocale(body.locale);
    const first = [...(c.lots ?? [])].sort((a, b) => a.lot_no - b.lot_no)[0];
    if (first?.due_at) {
      const url = c.order?.idempotency_key ? orderUrl(site.url, locale, orderTokenFor(c.order.idempotency_key)) : null;
      await sendMail(
        c.client.email,
        depositReceivedMail(locale, {
          name: c.client.name,
          reference: body.reference,
          dueDate: formatDate(first.due_at, locale),
          url,
        }),
      );
    }
  }
  back(id, "done=deposit");
}

export async function deliverLotAction(formData: FormData) {
  const actor = await requireAdmin();
  const contractId = String(formData.get("contractId") ?? "");
  const lotId = String(formData.get("lotId") ?? "");
  if (!idSchema.safeParse(contractId).success || !idSchema.safeParse(lotId).success) redirect("/admin/contrats");
  const { error } = await createAdminClient().rpc("mark_lot_delivered", { p_lot_id: lotId, p_actor: actor });
  if (error) back(contractId, "error=lot");
  await audit(actor, "deliver", "contract_lots", lotId);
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
  const { error } = await createAdminClient().rpc("mark_invoice_paid", { p_invoice_id: invoiceId, p_actor: actor });
  if (error) back(contractId, "error=paid");
  back(contractId, "done=paid");
}
