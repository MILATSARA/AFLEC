"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { resendQuote, saveQuoteDraft, sendQuote } from "@/lib/commercial/server/quotes";
import type { DraftIssue } from "@/lib/commercial/quote";

export interface DraftState {
  issues: DraftIssue[];
}

async function requireAdmin() {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  return admin.user.email ?? admin.user.id;
}

function numberOf(v: unknown): number {
  const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : Number.NaN;
}

/** Brouillon : création (sans id) ou mise à jour. Toutes les règles sont revérifiées côté serveur. */
export async function saveDraftAction(_prev: DraftState, formData: FormData): Promise<DraftState> {
  const actor = await requireAdmin();
  let rows: unknown;
  try {
    rows = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return { issues: ["invalid"] };
  }
  const items = (Array.isArray(rows) ? rows : []).map((r: Record<string, unknown>) => ({
    serviceCode: r.serviceCode ? String(r.serviceCode) : null,
    label: { fr: String(r.labelFr ?? ""), en: String(r.labelEn ?? ""), mg: String(r.labelMg ?? "") },
    qty: numberOf(r.qty),
    unitPrice: numberOf(r.unitPrice),
    lotNo: numberOf(r.lotNo),
    deliveryDays: numberOf(r.deliveryDays),
  }));
  const id = String(formData.get("id") ?? "");
  const leadId = String(formData.get("leadId") ?? "");
  const result = await saveQuoteDraft(
    {
      leadId: leadId || null,
      client: {
        name: String(formData.get("clientName") ?? ""),
        email: String(formData.get("clientEmail") ?? ""),
        organisation: String(formData.get("clientOrganisation") ?? ""),
        phone: String(formData.get("clientPhone") ?? ""),
        country: String(formData.get("clientCountry") ?? ""),
      },
      currency: String(formData.get("currency") ?? "MGA"),
      locale: String(formData.get("locale") ?? "fr"),
      validUntil: String(formData.get("validUntil") ?? "") || null,
      notes: String(formData.get("notes") ?? ""),
      items,
    },
    actor,
    z.uuid().safeParse(id).success ? id : undefined,
  );
  if (!result.ok) return { issues: result.issues };
  revalidatePath("/admin/devis");
  redirect(`/admin/devis/${result.id}`);
}

export interface SendState {
  status: "idle" | "sent" | "error";
  url?: string;
  mailed?: boolean;
  error?: string;
}

const sendErrors: Record<string, string> = {
  not_found: "Devis introuvable.",
  not_sendable: "Ce devis ne peut pas être envoyé dans son état actuel.",
  validity_in_past: "La date de validité est dépassée : modifiez-la avant l'envoi.",
  empty: "Le devis n'a aucune ligne ou un total nul.",
};

/** Envoi réel au client : exige la case de confirmation. */
export async function sendQuoteAction(_prev: SendState, formData: FormData): Promise<SendState> {
  const actor = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return { status: "error", error: sendErrors.not_found };
  if (formData.get("confirm") !== "on") return { status: "error", error: "Cochez la case pour confirmer l'envoi réel." };
  const mode = String(formData.get("mode") ?? "send");
  const r = mode === "resend" ? await resendQuote(id, actor) : await sendQuote(id, actor);
  if (!r.ok) return { status: "error", error: sendErrors[r.code] ?? "Envoi impossible." };
  revalidatePath(`/admin/devis/${id}`);
  revalidatePath("/admin/devis");
  return { status: "sent", url: r.url, mailed: r.mailed };
}
