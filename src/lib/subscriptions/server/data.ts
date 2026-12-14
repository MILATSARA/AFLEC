import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import type { Tables } from "@/lib/supabase/database.types";
import { hashToken, looksLikeToken } from "@/lib/newsletter";
import { toCurrency } from "@/lib/commercial/server/data";
import type { ClientSession } from "@/lib/portal/server/session";
import { computeMrr, isPlanInterval, type Mrr, type PlanInterval } from "../periods";
import { isSubscriptionStatus, type SubscriptionStatus } from "../machine";

export type PlanRow = Tables<"plans">;
export type SubscriptionRow = Tables<"subscriptions">;
export type ReportRow = Tables<"subscription_reports">;
export type InvoiceRow = Tables<"invoices">;

export const statusOf = (v: string): SubscriptionStatus => (isSubscriptionStatus(v) ? v : "en_attente");
export const intervalOf = (v: string): PlanInterval => (isPlanInterval(v) ? v : "mois");

/** Formules actives, lues avec la clé publique (la sécurité par ligne ne rend que les formules actives). */
export async function listActivePlans(): Promise<PlanRow[]> {
  try {
    const db = createPublicClient();
    if (!db) return [];
    const { data } = await db.from("plans").select("*").eq("active", true).order("price_mga");
    return data ?? [];
  } catch {
    return [];
  }
}

export async function getActivePlan(code: string): Promise<PlanRow | null> {
  const plans = await listActivePlans();
  return plans.find((p) => p.code === code) ?? null;
}

export interface SubscriptionBundle {
  subscription: SubscriptionRow;
  plan: PlanRow;
  nextPlan: PlanRow | null;
  client: Tables<"clients">;
  invoices: InvoiceRow[];
  reports: ReportRow[];
}

const BUNDLE_SELECT =
  "*, plan:plans!plan_id(*), nextPlan:plans!next_plan_id(*), client:clients(*), invoices(*), reports:subscription_reports(*)";

type BundleRow = SubscriptionRow & {
  plan: PlanRow | null;
  nextPlan: PlanRow | null;
  client: Tables<"clients"> | null;
  invoices: InvoiceRow[] | null;
  reports: ReportRow[] | null;
};

function toBundle(row: BundleRow): SubscriptionBundle | null {
  const { plan, nextPlan, client, invoices, reports, ...subscription } = row;
  if (!plan || !client) return null;
  return {
    subscription,
    plan,
    nextPlan,
    client,
    invoices: (invoices ?? []).filter((i) => i.kind === "abonnement").sort((a, b) => (b.period_start ?? "").localeCompare(a.period_start ?? "")),
    reports: [...(reports ?? [])].sort((a, b) => b.period.localeCompare(a.period)),
  };
}

/** Résout un abonnement à partir du jeton de son lien de suivi : seule l'empreinte est stockée. */
export async function findSubscriptionByToken(token: string): Promise<SubscriptionBundle | null> {
  if (!looksLikeToken(token)) return null;
  const { data } = await createAdminClient()
    .from("subscriptions")
    .select(BUNDLE_SELECT)
    .eq("public_token_hash", hashToken(token))
    .maybeSingle();
  return data ? toBundle(data as unknown as BundleRow) : null;
}

export async function getSubscriptionBundle(id: string): Promise<SubscriptionBundle | null> {
  const { data } = await createAdminClient().from("subscriptions").select(BUNDLE_SELECT).eq("id", id).maybeSingle();
  return data ? toBundle(data as unknown as BundleRow) : null;
}

/**
 * Abonnements du client connecté. La lecture passe par SA session : la sécurité par ligne ne lui rend que ses
 * propres abonnements, factures et rapports (rapports masqués pendant une suspension).
 */
export async function loadClientSubscriptions(session: ClientSession): Promise<SubscriptionBundle[]> {
  const { data } = await session.db
    .from("subscriptions")
    .select(BUNDLE_SELECT)
    .neq("status", "resiliee")
    .order("created_at", { ascending: false });
  return (data ?? []).map((r) => toBundle(r as unknown as BundleRow)).filter((b): b is SubscriptionBundle => b !== null);
}

/** Formules actives vers lesquelles un abonné peut passer (lecture publique). */
export async function plansToSwitchTo(currentPlanId: string): Promise<PlanRow[]> {
  return (await listActivePlans()).filter((p) => p.id !== currentPlanId);
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

export interface AdminSubscription {
  id: string;
  number: string;
  status: SubscriptionStatus;
  clientName: string;
  clientEmail: string;
  planName: string;
  planInterval: PlanInterval;
  priceCents: number;
  currency: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  openInvoice: { id: string; number: string; dueDate: string | null; totalCents: number; periodStart: string | null } | null;
  pendingPayment: boolean;
}

export interface AdminReport {
  id: string;
  subscriptionId: string;
  subscriptionNumber: string;
  clientName: string;
  period: string;
  dueAt: string;
  deliveredAt: string | null;
  filePath: string | null;
}

export interface AdminOverview {
  subscriptions: AdminSubscription[];
  reports: AdminReport[];
  plans: PlanRow[];
  mrr: Mrr;
}

export async function loadAdminOverview(): Promise<AdminOverview> {
  const db = createAdminClient();
  const [{ data: subs }, { data: reports }, { data: plans }] = await Promise.all([
    db
      .from("subscriptions")
      .select("*, plan:plans!plan_id(name,interval), client:clients(name,email), invoices(id,number,kind,status,due_date,total_cents,period_start, payments(status))")
      .order("created_at", { ascending: false }),
    db
      .from("subscription_reports")
      .select("*, subscription:subscriptions(number, client:clients(name))")
      .order("due_at", { ascending: false })
      .limit(200),
    db.from("plans").select("*").order("price_mga"),
  ]);

  const subscriptions: AdminSubscription[] = (subs ?? []).map((s) => {
    const open = (s.invoices ?? []).find((i) => i.kind === "abonnement" && i.status === "emise") ?? null;
    return {
      id: s.id,
      number: s.number,
      status: statusOf(s.status),
      clientName: s.client?.name ?? "?",
      clientEmail: s.client?.email ?? "",
      planName: (s.plan?.name as { fr?: string } | null)?.fr ?? "?",
      planInterval: intervalOf(s.plan?.interval ?? "mois"),
      priceCents: s.price_cents,
      currency: toCurrency(s.currency),
      periodEnd: s.current_period_end,
      cancelAtPeriodEnd: s.cancel_at_period_end,
      openInvoice: open
        ? { id: open.id, number: open.number, dueDate: open.due_date, totalCents: open.total_cents, periodStart: open.period_start }
        : null,
      pendingPayment: !!open && (open.payments ?? []).some((p) => p.status === "en_verification"),
    };
  });

  return {
    subscriptions,
    reports: (reports ?? []).map((r) => ({
      id: r.id,
      subscriptionId: r.subscription_id,
      subscriptionNumber: r.subscription?.number ?? "?",
      clientName: r.subscription?.client?.name ?? "?",
      period: r.period,
      dueAt: r.due_at,
      deliveredAt: r.delivered_at,
      filePath: r.file_path,
    })),
    plans: plans ?? [],
    mrr: computeMrr(subscriptions.map((s) => ({ status: s.status, priceCents: s.priceCents, interval: s.planInterval, currency: s.currency }))),
  };
}
