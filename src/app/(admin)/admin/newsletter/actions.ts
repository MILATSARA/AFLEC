"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { site } from "@/config/site";
import { isLocale, type Locale } from "@/i18n/routing";
import { getAdminUser } from "@/lib/supabase/server";
import { pickLocalized } from "@/lib/posts";
import { REAL_SEND_PHRASE, listUnsubscribeHeaders, unsubscribeApiUrl, unsubscribePageUrl } from "@/lib/newsletter";
import { newsletterMail } from "@/lib/resend/templates";
import { sendBatch } from "@/lib/resend/send";

export interface CampaignState {
  status: "idle" | "ok" | "error";
  message?: string;
}

const LANGS = ["fr", "en", "mg"] as const;
const schema = z.object({ mode: z.enum(["test", "reel"]), confirm: z.string().max(40) });

function collect(formData: FormData, prefix: string, max: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of LANGS) {
    const v = String(formData.get(`${prefix}_${l}`) ?? "").trim();
    if (v) out[l] = v.slice(0, max);
  }
  return out;
}

export async function sendCampaign(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");

  const parsed = schema.safeParse({ mode: formData.get("mode"), confirm: String(formData.get("confirm") ?? "") });
  if (!parsed.success) return { status: "error", message: "Choisissez le mode d'envoi." };
  const subject = collect(formData, "subject", 200);
  const body = collect(formData, "body", 20_000);
  for (const l of LANGS) {
    if (Boolean(subject[l]) !== Boolean(body[l])) {
      return { status: "error", message: `Langue ${l.toUpperCase()} : renseignez à la fois l'objet et le texte, ou aucun des deux.` };
    }
  }
  if (!subject.fr || !body.fr) {
    return { status: "error", message: "L'objet et le texte en français sont obligatoires (langue de repli)." };
  }

  const secret = process.env.NEWSLETTER_SECRET ?? "";
  if (!secret) {
    return { status: "error", message: "NEWSLETTER_SECRET n'est pas configuré : les liens de désinscription ne pourraient pas être signés." };
  }

  if (parsed.data.mode === "test") {
    // Test : un seul message, à l'administrateur connecté, avec un lien de désinscription factice.
    const to = admin.user.email;
    if (!to) return { status: "error", message: "Votre compte administrateur n'a pas d'adresse e-mail." };
    const mail = newsletterMail("fr", `[TEST] ${subject.fr}`, body.fr, `${site.url}/fr/newsletter/desinscription`);
    const sent = await sendBatch([{ to, mail }]);
    if (sent === 0) return { status: "error", message: "Le message de test n'a pas pu être envoyé (voir les journaux)." };
    await admin.supabase.from("newsletter_campaigns").insert({
      subject: subject,
      body: body,
      mode: "test",
      recipients: sent,
      sent_by: admin.user.id,
    });
    revalidatePath("/admin/newsletter");
    return { status: "ok", message: `Message de test envoyé à ${to}.` };
  }

  // Envoi réel : confirmation explicite obligatoire, uniquement aux abonnés confirmés et non désinscrits.
  if (parsed.data.confirm.trim() !== REAL_SEND_PHRASE) {
    return { status: "error", message: `Pour un envoi réel, saisissez exactement « ${REAL_SEND_PHRASE} » dans la case de confirmation.` };
  }
  const { data: subscribers, error } = await admin.supabase
    .from("newsletter_subscribers")
    .select("id,email,locale")
    .not("confirmed_at", "is", null)
    .is("unsubscribed_at", null);
  if (error) return { status: "error", message: "Impossible de lire la liste des abonnés." };
  if (!subscribers || subscribers.length === 0) {
    return { status: "error", message: "Aucun abonné confirmé : rien n'a été envoyé." };
  }

  const items = subscribers.map((s) => {
    const locale: Locale = isLocale(s.locale) ? s.locale : "fr";
    const subj = pickLocalized(subject, locale)?.text ?? subject.fr;
    const text = pickLocalized(body, locale)?.text ?? body.fr;
    return {
      to: s.email,
      mail: newsletterMail(locale, subj, text, unsubscribePageUrl(site.url, locale, s.id, secret)),
      headers: listUnsubscribeHeaders(unsubscribeApiUrl(site.url, s.id, secret)),
    };
  });
  const sent = await sendBatch(items);
  await admin.supabase.from("newsletter_campaigns").insert({
    subject: subject,
    body: body,
    mode: "reel",
    recipients: sent,
    sent_by: admin.user.id,
  });
  revalidatePath("/admin/newsletter");
  if (sent < items.length) {
    return {
      status: "error",
      message: `Envoi partiel : ${sent} message(s) acceptés sur ${items.length}. Vérifiez le domaine d'envoi Resend et les journaux.`,
    };
  }
  return { status: "ok", message: `${sent} message(s) envoyé(s).` };
}
