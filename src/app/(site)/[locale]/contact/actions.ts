"use server";

import { headers } from "next/headers";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "@/lib/resend/send";
import { applicantMail, ownerMail } from "@/lib/resend/templates";
import { fieldErrors, leadSchema } from "@/lib/validation/lead";
import { filledTooFast, hashIp, isRateLimited } from "@/lib/rate-limit";
import frMessages from "../../../../../messages/fr.json";
import enMessages from "../../../../../messages/en.json";

export interface ContactState {
  status: "idle" | "ok" | "error";
  errors?: Record<string, string>;
  code?: "rate" | "generic";
}

export async function submitLead(_prev: ContactState, formData: FormData): Promise<ContactState> {
  // Honeypot : un robot remplit le champ caché. On feint le succès.
  if (String(formData.get("website") ?? "") !== "") return { status: "ok" };

  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) {
    return { status: "error", code: "generic" };
  }

  const parsed = leadSchema.safeParse({
    fullName: formData.get("fullName"),
    organisation: formData.get("organisation") ?? "",
    email: formData.get("email"),
    phone: formData.get("phone") ?? "",
    sector: formData.get("sector"),
    service: formData.get("service"),
    message: formData.get("message"),
    consent: formData.get("consent") === "on",
    locale: formData.get("locale"),
  });
  if (!parsed.success) return { status: "error", errors: fieldErrors(parsed.error) };
  const lead = parsed.data;

  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const ipHash = hashIp(ip, process.env.IP_HASH_SALT ?? "");
    const db = createAdminClient();

    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash)
      .gte("created_at", since);
    if (isRateLimited(count ?? 0)) return { status: "error", code: "rate" };

    const { error } = await db.from("leads").insert({
      full_name: lead.fullName,
      organisation: lead.organisation || null,
      email: lead.email,
      phone: lead.phone || null,
      sector: lead.sector,
      service: lead.service,
      message: lead.message,
      locale: lead.locale,
      consent: true,
      ip_hash: ipHash,
    });
    if (error) {
      console.error("[lead] enregistrement impossible");
      return { status: "error", code: "generic" };
    }

    // E-mails : un échec n'annule pas la demande déjà enregistrée.
    const messages = lead.locale === "fr" ? frMessages : enMessages;
    const serviceLabel = messages.contact.services[lead.service];
    const data = { ...lead, organisation: lead.organisation ?? "", phone: lead.phone ?? "" };
    const notifyTo = process.env.LEAD_NOTIFY_TO;
    if (notifyTo) await sendMail(notifyTo, ownerMail(data), lead.email);
    await sendMail(lead.email, applicantMail(data, site.replyDelayHours, serviceLabel));
  } catch {
    console.error("[lead] erreur inattendue");
    return { status: "error", code: "generic" };
  }
  return { status: "ok" };
}
