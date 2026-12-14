import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { ContractBody } from "@/lib/commercial/contract";
import { pickLabel } from "@/lib/i18n-server";
import { daysRemaining, deadlineAlert, type DeadlineAlert } from "@/lib/payments/deadlines";

export interface AdminLotRow {
  id: string;
  projectId: string;
  client: string;
  reference: string;
  lotNo: number;
  title: string;
  status: string;
  dueAt: string | null;
  deliveredAt: string | null;
  daysLeft: number | null;
  alert: DeadlineAlert;
  fileCount: number;
}

/** Tableau de bord des échéances : tous les lots non livrés, calculés côté serveur, les plus urgents d'abord. */
export async function loadAdminLots(db: SupabaseClient<Database>, now: Date = new Date()): Promise<AdminLotRow[]> {
  const { data } = await db
    .from("deliverable_lots")
    .select(
      `id,lot_no,title,status,
       schedule:contract_lots(due_at,delivered_at),
       files:deliverable_files(id),
       project:projects(id,status,client:clients(name),contract:contracts(body_snapshot))`,
    );
  const rows = (data ?? [])
    .filter((l) => l.project && l.project.status !== "termine")
    .map<AdminLotRow>((l) => {
      const due = l.schedule?.due_at ?? null;
      const deliveredAt = l.schedule?.delivered_at ?? null;
      const body = l.project?.contract?.body_snapshot as unknown as ContractBody | undefined;
      return {
        id: l.id,
        projectId: l.project!.id,
        client: l.project?.client?.name ?? "",
        reference: body?.reference ?? "",
        lotNo: l.lot_no,
        title: pickLabel(l.title, "fr"),
        status: l.status,
        dueAt: due,
        deliveredAt,
        daysLeft: due && !deliveredAt ? daysRemaining(due, now) : null,
        alert: deadlineAlert({ dueAt: due, deliveredAt }, now),
        fileCount: (l.files ?? []).length,
      };
    });
  const rank: Record<DeadlineAlert, number> = { late: 0, j1: 1, ok: 2, waiting: 3, delivered: 4 };
  return rows.sort((a, b) => rank[a.alert] - rank[b.alert] || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9"));
}
