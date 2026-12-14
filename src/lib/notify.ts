import "server-only";
import { createHash } from "node:crypto";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { isReservedAddress } from "@/lib/resend/guard";
import { sendMail } from "@/lib/resend/send";
import { internalMail } from "@/lib/resend/templates-commercial";
import type { Mail } from "@/lib/resend/templates";
import { isEmailPreview } from "@/lib/resend/preview";

export type NotifyResult = "sent" | "preview" | "skipped" | "failed" | "duplicate";

export interface NotifyInput {
  /** Type d'événement (ex. lot_delivered). */
  kind: string;
  /** Objet concerné ; avec `kind`, `level` et le destinataire, il rend l'envoi unique. */
  entityId: string;
  level?: number;
  to: string;
  locale: string;
  mail: Mail;
}

/** UUID déterministe (v5 simplifié) pour les notifications qui ne portent pas sur une ligne précise. */
export function uuidFrom(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Envoie (ou prévisualise) un e-mail et le journalise. L'unicité (kind, entity, level, destinataire) garantit
 * qu'un même événement n'écrit jamais deux fois à la même personne, même si l'action est rejouée.
 * Un envoi échoué peut être retenté. Ne lève jamais.
 */
export async function notify(i: NotifyInput): Promise<NotifyResult> {
  try {
    const db = createAdminClient();
    const to = i.to.trim().toLowerCase();
    const key = { kind: i.kind, entity_id: i.entityId, level: i.level ?? 0, to_email: to };
    const { data: inserted, error } = await db
      .from("notification_log")
      .insert({ ...key, locale: i.locale, subject: i.mail.subject.slice(0, 200), status: "failed" })
      .select("id")
      .maybeSingle();

    let rowId = inserted?.id;
    if (error) {
      if (error.code !== "23505") return "failed";
      const { data: existing } = await db
        .from("notification_log")
        .select("id,status")
        .match(key)
        .maybeSingle();
      if (!existing || existing.status !== "failed") return "duplicate";
      rowId = existing.id;
    }

    let status: "sent" | "preview" | "skipped" | "failed";
    if (isReservedAddress(to)) status = "skipped";
    else if (await isEmailPreview()) status = "preview";
    else status = (await sendMail(to, i.mail)) ? "sent" : "failed";

    if (rowId !== undefined) await db.from("notification_log").update({ status }).eq("id", rowId);
    return status;
  } catch {
    console.error("[notify] exception");
    return "failed";
  }
}

/** Notification interne au propriétaire (LEAD_NOTIFY_TO), en français. Sans destinataire configuré : ignorée. */
export async function notifyAdmin(i: {
  kind: string;
  entityId: string;
  level?: number;
  subject: string;
  lines: string[];
  path?: string;
}): Promise<NotifyResult> {
  const to = process.env.LEAD_NOTIFY_TO;
  if (!to) return "skipped";
  return notify({
    kind: i.kind,
    entityId: i.entityId,
    level: i.level,
    to,
    locale: "fr",
    mail: internalMail(i.subject, i.lines, i.path ? `${site.url}${i.path}` : undefined),
  });
}
