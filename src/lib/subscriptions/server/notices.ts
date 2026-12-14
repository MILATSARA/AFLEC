import "server-only";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/commercial/money";
import { madagascarDate } from "@/lib/commercial/clock";
import { toCurrency, toLocale } from "@/lib/commercial/server/data";
import { notify, notifyAdmin, uuidFrom, type NotifyResult } from "@/lib/notify";
import { reminderLevel } from "@/lib/payments/reminders";
import { invoiceReminderMail } from "@/lib/resend/templates-portal";
import {
  reportDeliveredMail,
  subscriptionCancelMail,
  subscriptionInvoiceMail,
  subscriptionNoticeMail,
  subscriptionPaidMail,
  subscriptionWelcomeMail,
  type SubscriptionNoticeKind,
} from "@/lib/resend/templates-subscription";
import { formatPeriodLabel } from "../format";
import { addDaysToDate, SUSPEND_AFTER_DAYS } from "../periods";
import { subscriptionUrl } from "../schemas";
import { subscriptionTokenFor } from "./tokens";

const delivered = (r: NotifyResult) => r === "sent" || r === "preview" || r === "skipped";

interface Ctx {
  id: string;
  number: string;
  status: string;
  locale: ReturnType<typeof toLocale>;
  currency: ReturnType<typeof toCurrency>;
  priceCents: number;
  periodEnd: string | null;
  trialEndsOn: string | null;
  client: { name: string; email: string };
  url: string;
  spaceUrl: string;
}

async function loadContext(subscriptionId: string): Promise<Ctx | null> {
  const { data: s } = await createAdminClient()
    .from("subscriptions")
    .select("id,number,status,locale,currency,price_cents,current_period_end,trial_ends_on,idempotency_key, client:clients(name,email)")
    .eq("id", subscriptionId)
    .maybeSingle();
  if (!s?.client) return null;
  const locale = toLocale(s.locale);
  return {
    id: s.id,
    number: s.number,
    status: s.status,
    locale,
    currency: toCurrency(s.currency),
    priceCents: s.price_cents,
    periodEnd: s.current_period_end,
    trialEndsOn: s.trial_ends_on,
    client: s.client,
    url: s.idempotency_key ? subscriptionUrl(site.url, locale, subscriptionTokenFor(s.idempotency_key)) : `${site.url}/${locale}/espace`,
    spaceUrl: `${site.url}/${locale}/espace`,
  };
}

async function loadInvoice(invoiceId: string) {
  const { data } = await createAdminClient()
    .from("invoices")
    .select("id,number,total_cents,currency,due_date,period_start,period_end,subscription_id")
    .eq("id", invoiceId)
    .maybeSingle();
  return data;
}

const lastDay = (periodEnd: string | null) => (periodEnd ? addDaysToDate(periodEnd, -1) : null);

/** Souscription enregistrée : e-mail au client (lien de suivi et de paiement) et alerte au propriétaire. */
export async function notifySubscriptionCreated(subscriptionId: string, invoiceId: string | null): Promise<void> {
  const ctx = await loadContext(subscriptionId);
  const inv = invoiceId ? await loadInvoice(invoiceId) : null;
  if (!ctx || !inv) return;
  await notify({
    kind: "sub_welcome",
    entityId: ctx.id,
    to: ctx.client.email,
    locale: ctx.locale,
    mail: subscriptionWelcomeMail(ctx.locale, {
      name: ctx.client.name,
      number: ctx.number,
      invoiceNumber: inv.number,
      amount: formatMoney(inv.total_cents, ctx.currency, ctx.locale),
      dueDate: inv.due_date ? formatDate(inv.due_date, ctx.locale) : "",
      trialEnd: ctx.trialEndsOn ? formatDate(ctx.trialEndsOn, ctx.locale) : null,
      url: ctx.url,
    }),
  });
  await notifyAdmin({
    kind: "sub_created",
    entityId: ctx.id,
    subject: `Nouvel abonnement ${ctx.number}`,
    lines: [
      `${ctx.client.name} (${ctx.client.email}) a souscrit l'abonnement ${ctx.number} : ${formatMoney(ctx.priceCents, ctx.currency, "fr")}.`,
      `Première facture ${inv.number}, à régler avant le ${inv.due_date ? formatDate(inv.due_date, "fr") : "?"}. L'abonnement démarre à la confirmation du paiement.`,
    ],
    path: "/admin/abonnements",
  });
}

/** Paiement d'une facture d'abonnement confirmé : période accordée, rapport planifié, reprise éventuelle. */
export async function notifySubscriptionPaid(invoiceId: string): Promise<void> {
  const inv = await loadInvoice(invoiceId);
  if (!inv?.subscription_id) return;
  const ctx = await loadContext(inv.subscription_id);
  if (!ctx) return;
  const db = createAdminClient();
  const [{ data: report }, { data: last }] = await Promise.all([
    db.from("subscription_reports").select("due_at").eq("subscription_id", ctx.id).order("period", { ascending: false }).limit(1).maybeSingle(),
    db.from("audit_log").select("meta").eq("entity", "subscriptions").eq("entity_id", ctx.id).eq("action", "status").order("at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const from = (last?.meta as { from?: string } | null)?.from;
  await notify({
    kind: "sub_paid",
    entityId: invoiceId,
    to: ctx.client.email,
    locale: ctx.locale,
    mail: subscriptionPaidMail(ctx.locale, {
      name: ctx.client.name,
      invoiceNumber: inv.number,
      amount: formatMoney(inv.total_cents, ctx.currency, ctx.locale),
      until: ctx.periodEnd ? formatDate(lastDay(ctx.periodEnd)!, ctx.locale) : "",
      reportDue: report?.due_at ? formatDate(report.due_at, ctx.locale) : null,
      resumed: from === "impayee" || from === "suspendue",
      url: ctx.url,
    }),
  });
}

/** Résiliation demandée (par le client ou l'administrateur) : confirmation écrite, sans pénalité. */
export async function notifySubscriptionCancel(subscriptionId: string, effectiveOn: string | null): Promise<void> {
  const ctx = await loadContext(subscriptionId);
  if (!ctx) return;
  await notify({
    kind: effectiveOn ? "sub_cancel_requested" : "sub_cancelled",
    entityId: ctx.id,
    to: ctx.client.email,
    locale: ctx.locale,
    mail: subscriptionCancelMail(ctx.locale, {
      name: ctx.client.name,
      number: ctx.number,
      effective: effectiveOn ? formatDate(lastDay(effectiveOn)!, ctx.locale) : null,
      url: ctx.url,
    }),
  });
  await notifyAdmin({
    kind: "sub_cancel_admin",
    entityId: ctx.id,
    level: effectiveOn ? 1 : 2,
    subject: `Résiliation : abonnement ${ctx.number}`,
    lines: [
      effectiveOn
        ? `${ctx.client.name} a demandé la résiliation de ${ctx.number}, effective après le ${formatDate(lastDay(effectiveOn)!, "fr")} (fin de période).`
        : `L'abonnement ${ctx.number} de ${ctx.client.name} est résilié.`,
    ],
    path: "/admin/abonnements",
  });
}

export async function notifyReportDelivered(reportId: string): Promise<void> {
  const { data: r } = await createAdminClient()
    .from("subscription_reports")
    .select("id,period,subscription_id")
    .eq("id", reportId)
    .maybeSingle();
  if (!r) return;
  const ctx = await loadContext(r.subscription_id);
  if (!ctx) return;
  await notify({
    kind: "sub_report_delivered",
    entityId: r.id,
    to: ctx.client.email,
    locale: ctx.locale,
    mail: reportDeliveredMail(ctx.locale, { name: ctx.client.name, period: formatPeriodLabel(r.period, ctx.locale), url: ctx.spaceUrl }),
  });
}

// ---------------------------------------------------------------------------
// Passage de facturation périodique
// ---------------------------------------------------------------------------

export interface BillingChange {
  subscription_id: string;
  from: string;
  to: string;
  reason: string;
  invoice_id?: string;
}

export interface BillingResult {
  today: string;
  issued: { subscription_id: string; invoice_id: string }[];
  changes: BillingChange[];
  late_reports: { report_id: string; subscription_id: string; period: string; due_at: string }[];
}

export interface NoticeSummary {
  sent: number;
  duplicates: number;
  failed: number;
}

/** E-mails d'un passage de facturation. Chaque envoi est unique par (type, objet, destinataire) : on peut rejouer. */
export async function sendBillingNotices(result: BillingResult, now: Date): Promise<NoticeSummary> {
  const out: NoticeSummary = { sent: 0, duplicates: 0, failed: 0 };
  const count = (r: NotifyResult) => {
    if (r === "duplicate") out.duplicates += 1;
    else if (delivered(r)) out.sent += 1;
    else out.failed += 1;
  };

  // 1. Factures de la période suivante.
  for (const i of result.issued) {
    const [ctx, inv] = await Promise.all([loadContext(i.subscription_id), loadInvoice(i.invoice_id)]);
    if (!ctx || !inv || !inv.period_start || !inv.period_end) continue;
    count(
      await notify({
        kind: "sub_invoice",
        entityId: inv.id,
        to: ctx.client.email,
        locale: ctx.locale,
        mail: subscriptionInvoiceMail(ctx.locale, {
          name: ctx.client.name,
          invoiceNumber: inv.number,
          amount: formatMoney(inv.total_cents, toCurrency(inv.currency), ctx.locale),
          periodEnd: formatDate(lastDay(inv.period_start)!, ctx.locale),
          from: formatDate(inv.period_start, ctx.locale),
          to: formatDate(lastDay(inv.period_end)!, ctx.locale),
          dueDate: inv.due_date ? formatDate(inv.due_date, ctx.locale) : "",
          url: ctx.url,
        }),
      }),
    );
  }

  // 2. Changements d'état : un seul avis par abonnement, celui de l'état final.
  const last = new Map<string, BillingChange>();
  for (const c of result.changes) last.set(c.subscription_id, c);
  for (const c of last.values()) {
    const ctx = await loadContext(c.subscription_id);
    if (!ctx) continue;
    const inv = c.invoice_id ? await loadInvoice(c.invoice_id) : null;
    let kind: SubscriptionNoticeKind;
    let entityId: string;
    let key: string;
    if (c.to === "impayee") [kind, entityId, key] = ["overdue", inv?.id ?? ctx.id, "sub_impayee"];
    else if (c.to === "suspendue") [kind, entityId, key] = ["suspended", inv?.id ?? ctx.id, "sub_suspendue"];
    else if (c.reason === "period_ended_cancelled") [kind, entityId, key] = ["ended", ctx.id, "sub_ended"];
    else [kind, entityId, key] = ["closed", ctx.id, "sub_closed"];
    const due = inv?.due_date ?? result.today;
    count(
      await notify({
        kind: key,
        entityId,
        to: ctx.client.email,
        locale: ctx.locale,
        mail: subscriptionNoticeMail(ctx.locale, kind, {
          name: ctx.client.name,
          number: ctx.number,
          invoiceNumber: inv?.number ?? "",
          amount: inv ? formatMoney(inv.total_cents, toCurrency(inv.currency), ctx.locale) : "",
          dueDate: formatDate(due, ctx.locale),
          suspendOn: formatDate(addDaysToDate(due, SUSPEND_AFTER_DAYS), ctx.locale),
          url: ctx.url,
        }),
      }),
    );
  }

  // 3. Rappel courtois (J+1 à J+6) pour une facture échue qui n'est pas encore « impayée ».
  const today = madagascarDate(now);
  const { data: overdue } = await createAdminClient()
    .from("invoices")
    .select("id,number,total_cents,currency,due_date,subscription_id, payments(status)")
    .eq("kind", "abonnement")
    .eq("status", "emise")
    .lt("due_date", today);
  for (const inv of overdue ?? []) {
    if (!inv.subscription_id || !inv.due_date) continue;
    if (reminderLevel(inv.due_date, now) !== 1) continue;
    if ((inv.payments ?? []).some((p) => p.status === "en_verification")) continue;
    const ctx = await loadContext(inv.subscription_id);
    if (!ctx) continue;
    count(
      await notify({
        kind: "invoice_reminder",
        entityId: inv.id,
        level: 1,
        to: ctx.client.email,
        locale: ctx.locale,
        mail: invoiceReminderMail(ctx.locale, 1, {
          name: ctx.client.name,
          number: inv.number,
          amount: formatMoney(inv.total_cents, toCurrency(inv.currency), ctx.locale),
          dueDate: formatDate(inv.due_date, ctx.locale),
          url: ctx.url,
        }),
      }),
    );
  }

  // 4. Rapports en retard : alerte quotidienne au propriétaire (dépassement des 5 jours).
  if (result.late_reports.length > 0) {
    const lines: string[] = [];
    for (const r of result.late_reports) {
      const ctx = await loadContext(r.subscription_id);
      lines.push(`EN RETARD — ${ctx?.client.name ?? "?"}, ${ctx?.number ?? ""}, rapport de ${formatPeriodLabel(r.period, "fr")} : échéance le ${formatDate(r.due_at, "fr")}.`);
    }
    await notifyAdmin({
      kind: "admin_reports_late",
      entityId: uuidFrom(`reports-late:${today}`),
      subject: `Rapports d'abonnement en retard : ${result.late_reports.length}`,
      lines,
      path: "/admin/abonnements",
    });
  }
  return out;
}

