import "server-only";
import { Resend } from "resend";
import { isReservedAddress } from "./guard";
import { isEmailPreview } from "./preview";
import type { Mail } from "./templates";

function config() {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  return key && from ? { key, from } : null;
}

/** Envoie un e-mail ; ne lève jamais. Renvoie false en cas d'échec (journal sans données personnelles). */
export async function sendMail(
  to: string,
  mail: Mail,
  options: { replyTo?: string; headers?: Record<string, string> } = {},
): Promise<boolean> {
  // Adresse réservée aux tests : jamais livrable, donc jamais envoyée.
  if (isReservedAddress(to)) return true;
  // Mode prévisualisation : rien ne part.
  if (await isEmailPreview()) return true;
  const c = config();
  if (!c) {
    console.error("[mail] Resend non configuré");
    return false;
  }
  try {
    const { error } = await new Resend(c.key).emails.send({
      from: c.from,
      to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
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

/** Envoi groupé (jusqu'à 100 messages par appel). Renvoie le nombre de messages acceptés. */
export async function sendBatch(
  all: { to: string; mail: Mail; headers?: Record<string, string> }[],
): Promise<number> {
  if (await isEmailPreview()) return all.length;
  const c = config();
  if (!c) {
    console.error("[mail] Resend non configuré");
    return 0;
  }
  // Les adresses réservées aux tests ne sont jamais envoyées (comptées comme acceptées).
  const items = all.filter((i) => !isReservedAddress(i.to));
  const resend = new Resend(c.key);
  let ok = all.length - items.length;
  for (let i = 0; i < items.length; i += 100) {
    // Resend limite le débit (environ 2 requêtes par seconde) : on espace les lots.
    if (i > 0) await new Promise((r) => setTimeout(r, 600));
    const chunk = items.slice(i, i + 100);
    try {
      const { error } = await resend.batch.send(
        chunk.map((it) => ({
          from: c.from,
          to: it.to,
          subject: it.mail.subject,
          html: it.mail.html,
          text: it.mail.text,
          ...(it.headers ? { headers: it.headers } : {}),
        })),
      );
      if (error) console.error("[mail] échec du lot:", error.name);
      else ok += chunk.length;
    } catch {
      console.error("[mail] exception du lot");
    }
  }
  return ok;
}
