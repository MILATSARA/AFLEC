import "server-only";
import type { ClientSession } from "./session";
import { daysRemaining, deadlineAlert, type DeadlineAlert } from "@/lib/payments/deadlines";
import type { ContractBody } from "@/lib/commercial/contract";

export interface DashLot {
  id: string;
  lotNo: number;
  title: unknown;
  status: string;
  clientFeedback: string | null;
  revision: number;
  deliveryDays: number;
  dueAt: string | null;
  deliveredAt: string | null;
  /** Jours calendaires restants (Madagascar), calculés ici côté serveur ; null si le lot n'a pas démarré. */
  daysLeft: number | null;
  alert: DeadlineAlert;
  files: { id: string; name: string; size: number }[];
}

export interface DashProject {
  id: string;
  title: unknown;
  status: string;
  reference: string;
  contractId: string | null;
  depositReceivedAt: string | null;
  lots: DashLot[];
  messages: { id: string; fromClient: boolean; body: string; createdAt: string }[];
}

export interface DashInvoice {
  id: string;
  number: string;
  kind: string;
  status: string;
  currency: string;
  totalCents: number;
  dueDate: string | null;
  pendingVerification: boolean;
}

export interface Dashboard {
  projects: DashProject[];
  invoices: DashInvoice[];
  quotes: { id: string; number: string }[];
}

const VISIBLE_STATUSES = new Set(["livre", "valide", "a_corriger"]);

/**
 * Tout ce que voit le client, lu avec SA session : la sécurité par ligne limite chaque requête à son périmètre.
 * Les fichiers d'un lot ne sont montrés qu'une fois le lot livré.
 */
export async function loadDashboard(session: ClientSession, now: Date = new Date()): Promise<Dashboard> {
  const { db } = session;
  const [{ data: projects }, { data: invoices }, { data: quotes }] = await Promise.all([
    db
      .from("projects")
      .select(
        `id,title,status,created_at,
         contract:contracts(id,body_snapshot,deposit_received_at),
         lots:deliverable_lots(id,lot_no,title,status,client_feedback,revision,
           schedule:contract_lots(due_at,delivered_at,delivery_days),
           files:deliverable_files(id,name,size)),
         messages(id,author_kind,body,created_at)`,
      )
      .order("created_at", { ascending: false }),
    db
      .from("invoices")
      .select("id,number,kind,status,currency,total_cents,due_date,issued_at,payments(status)")
      .neq("status", "brouillon")
      .order("issued_at", { ascending: false }),
    db.from("quotes").select("id,number").neq("status", "brouillon").order("created_at", { ascending: false }),
  ]);

  return {
    projects: (projects ?? []).map((p) => {
      const body = p.contract?.body_snapshot as unknown as ContractBody | undefined;
      const lots = [...(p.lots ?? [])]
        .sort((a, b) => a.lot_no - b.lot_no)
        .map<DashLot>((l) => {
          const due = l.schedule?.due_at ?? null;
          const deliveredAt = l.schedule?.delivered_at ?? null;
          return {
            id: l.id,
            lotNo: l.lot_no,
            title: l.title,
            status: l.status,
            clientFeedback: l.client_feedback,
            revision: l.revision,
            deliveryDays: l.schedule?.delivery_days ?? 0,
            dueAt: due,
            deliveredAt,
            daysLeft: due && !deliveredAt ? daysRemaining(due, now) : null,
            alert: deadlineAlert({ dueAt: due, deliveredAt }, now),
            files: VISIBLE_STATUSES.has(l.status) ? (l.files ?? []).map((f) => ({ id: f.id, name: f.name, size: f.size })) : [],
          };
        });
      return {
        id: p.id,
        title: p.title,
        status: p.status,
        reference: body?.reference ?? "",
        contractId: p.contract?.id ?? null,
        depositReceivedAt: p.contract?.deposit_received_at ?? null,
        lots,
        messages: [...(p.messages ?? [])]
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((m) => ({ id: m.id, fromClient: m.author_kind === "client", body: m.body, createdAt: m.created_at })),
      };
    }),
    invoices: (invoices ?? []).map((i) => ({
      id: i.id,
      number: i.number,
      kind: i.kind,
      status: i.status,
      currency: i.currency,
      totalCents: i.total_cents,
      dueDate: i.due_date,
      pendingVerification: (i.payments ?? []).some((p) => p.status === "en_verification"),
    })),
    quotes: quotes ?? [],
  };
}
