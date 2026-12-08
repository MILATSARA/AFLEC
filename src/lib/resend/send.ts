import "server-only";
import { Resend } from "resend";
import type { Mail } from "./templates";

/** Envoie un e-mail ; ne lève jamais. Renvoie false en cas d'échec (journal sans données personnelles). */
export async function sendMail(to: string, mail: Mail, replyTo?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) {
    console.error("[mail] Resend non configuré");
    return false;
  }
  try {
    const { error } = await new Resend(key).emails.send({
      from,
      to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(replyTo ? { replyTo } : {}),
    });
    if (error) {
      console.error("[mail] échec d'envoi:", error.name);
      return false;
    }
    return true;
  } catch {
    console.error("[mail] exception d'envoi");
    return false;
  }
}
