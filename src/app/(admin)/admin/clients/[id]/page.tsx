import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { pickLabel } from "@/lib/i18n-server";
import { formatMoney, type Currency } from "@/lib/commercial/money";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const { data: c } = await admin.supabase
    .from("clients")
    .select(
      `id,name,organisation,email,phone,country,created_at,owner_user_id,
       quotes(id,number,status,total_cents,currency),
       contracts(id,status,signed_at,body_snapshot),
       invoices(id,number,kind,status,total_cents,currency,due_date),
       projects(id,title,status)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!c) notFound();
  const money = (cents: number, cur: string) => formatMoney(cents, (cur === "EUR" ? "EUR" : "MGA") as Currency, "fr");

  return (
    <div className="max-w-4xl">
      <p><Link className="underline" href="/admin/clients">← Clients</Link></p>
      <h1 className="mt-2 text-2xl font-bold">{c.name}</h1>
      <p className="mt-1 text-sm text-muted">
        {c.organisation ? `${c.organisation} · ` : ""}{c.email}{c.phone ? ` · ${c.phone}` : ""}{c.country ? ` · ${c.country}` : ""} · client depuis le {formatDate(c.created_at, "fr")}
      </p>

      <section className="mt-6" aria-labelledby="projects">
        <h2 id="projects" className="text-xl font-semibold">Projets</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(c.projects ?? []).map((p) => (
            <li key={p.id}><Link className="underline" href={`/admin/projets/${p.id}`}>{pickLabel(p.title, "fr")}</Link> — {p.status}</li>
          ))}
          {(c.projects ?? []).length === 0 ? <li className="text-muted">Aucun projet.</li> : null}
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="quotes">
        <h2 id="quotes" className="text-xl font-semibold">Devis et contrats</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(c.quotes ?? []).map((q) => (
            <li key={q.id}><Link className="underline" href={`/admin/devis/${q.id}`}>{q.number}</Link> — {q.status} — {money(q.total_cents, q.currency)}</li>
          ))}
          {(c.contracts ?? []).map((k) => (
            <li key={k.id}><Link className="underline" href={`/admin/contrats/${k.id}`}>Contrat {(k.body_snapshot as { reference?: string } | null)?.reference ?? ""}</Link> — {k.status}{k.signed_at ? ` le ${formatDate(k.signed_at, "fr")}` : ""}</li>
          ))}
          {(c.quotes ?? []).length + (c.contracts ?? []).length === 0 ? <li className="text-muted">Aucun devis ni contrat.</li> : null}
        </ul>
      </section>

      <section className="mt-6" aria-labelledby="invoices">
        <h2 id="invoices" className="text-xl font-semibold">Factures</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(c.invoices ?? []).map((i) => (
            <li key={i.id}>
              <a className="underline" href={`/admin/documents/facture/${i.id}`}>{i.number}</a> — {i.kind} — {money(i.total_cents, i.currency)} — <strong>{i.status}</strong>
              {i.due_date && i.status === "emise" ? ` · échéance ${formatDate(i.due_date, "fr")}` : ""}
            </li>
          ))}
          {(c.invoices ?? []).length === 0 ? <li className="text-muted">Aucune facture.</li> : null}
        </ul>
      </section>
    </div>
  );
}
