import "server-only";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import { madagascarDate } from "@/lib/commercial/clock";
import type { ContractBody } from "@/lib/commercial/contract";
import { toCurrency, toLocale } from "@/lib/commercial/server/data";
import { notify, notifyAdmin, uuidFrom, type NotifyResult } from "@/lib/notify";
import { invoiceReminderMail } from "@/lib/resend/templates-portal";
import { pickLabel } from "@/lib/i18n-server";
import { daysRemaining, deadlineAlert } from "../deadlines";
import { reminderLevel } from "../reminders";

export interface ReminderSummary {
  checked: number;
  sent: number;
  duplicates: number;
  failed: number;
}

const delivered = (r: NotifyResult) => r === "sent" || r === "preview" || r === "skipped";

/**
 * Rappels de factures échues : niveau 1 (J+1), 2 (J+7) puis 3 (J+15), chacun envoyé une seule fois par facture
 * (journal des notifications). Une facture dont un paiement attend la vérification n'est pas relancée.
 */
export async function sendInvoiceReminders(now: Date = new Date()): Promise<ReminderSummary> {
  const db = createAdminClient();
  const today = madagascarDate(now);
  const { data: invoices } = await db
    .from("invoices")
    .select(
      "id,number,currency,total_cents,due_date, client:clients(name,email), contract:contracts(body_snapshot), order:orders(locale), payments(status,amount_cents)",
    )
    .eq("status", "emise")
    // Les factures d'abonnement ont leurs propres relances et leurs changements d'état (voir subscriptions/server/billing).
    .neq("kind", "abonnement")
    .not("due_date", "is", null)
    .lt("due_date", today);

  const out: ReminderSummary = { checked: 0, sent: 0, duplicates: 0, failed: 0 };
  for (const inv of invoices ?? []) {
    out.checked += 1;
    const level = reminderLevel(inv.due_date, now);
    if (level === 0 || !inv.client) continue;
    if ((inv.payments ?? []).some((p) => p.status === "en_verification")) continue;
    const paid = (inv.payments ?? []).filter((p) => p.status === "confirme").reduce((s, p) => s + p.amount_cents, 0);
    const body = (inv.contract?.body_snapshot ?? null) as unknown as ContractBody | null;
    const locale = toLocale(body?.locale ?? inv.order?.locale);
    const result = await notify({
      kind: "invoice_reminder",
      entityId: inv.id,
      level,
      to: inv.client.email,
      locale,
      mail: invoiceReminderMail(locale, level, {
        name: inv.client.name,
        number: inv.number,
        amount: formatMoney(inv.total_cents - paid, toCurrency(inv.currency), locale),
        dueDate: formatDate(inv.due_date!, locale),
        url: `${site.url}/${locale}/espace`,
      }),
    });
    if (result === "duplicate") out.duplicates += 1;
    else if (delivered(result)) out.sent += 1;
    else out.failed += 1;
  }
  return out;
}

/** Récapitulatif quotidien au propriétaire : lots en retard ou à rendre aujourd'hui ou demain (alerte J-1). */
export async function sendDueDigest(now: Date = new Date()): Promise<{ lots: number; result: NotifyResult | "none" }> {
  const { data } = await createAdminClient()
    .from("contract_lots")
    .select("lot_no,label,due_at,delivered_at, contract:contracts(body_snapshot, client:clients(name))")
    .is("delivered_at", null)
    .not("due_at", "is", null);

  const watched = (data ?? [])
    .map((l) => ({ l, alert: deadlineAlert({ dueAt: l.due_at, deliveredAt: l.delivered_at }, now) }))
    .filter((x) => x.alert === "late" || x.alert === "j1");
  if (watched.length === 0) return { lots: 0, result: "none" };

  const lines = watched.map(({ l, alert }) => {
    const body = l.contract?.body_snapshot as unknown as ContractBody | undefined;
    const who = l.contract?.client?.name ?? "?";
    const due = formatDate(l.due_at!, "fr");
    const state = alert === "late" ? "EN RETARD" : daysRemaining(l.due_at!, now) <= 0 ? "à rendre aujourd'hui" : "à rendre demain";
    return `${state} — ${who}, ${body?.reference ?? ""}, lot ${l.lot_no} (${pickLabel(l.label, "fr")}) : échéance le ${due}.`;
  });
  const result = await notifyAdmin({
    kind: "admin_due_digest",
    entityId: uuidFrom(`digest:${madagascarDate(now)}`),
    subject: `Échéances à surveiller : ${watched.length} lot(s)`,
    lines,
    path: "/admin/projets",
  });
  return { lots: watched.length, result };
}
