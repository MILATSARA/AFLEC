import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";

const STATUSES = ["nouveau", "contacte", "devis_envoye", "gagne", "perdu"] as const;
const updateSchema = z.object({
  id: z.uuid(),
  status: z.enum(STATUSES),
  internal_note: z.string().max(4000),
});

async function update(formData: FormData) {
  "use server";
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const parsed = updateSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
    internal_note: String(formData.get("internal_note") ?? ""),
  });
  if (!parsed.success) return;
  await admin.supabase
    .from("leads")
    .update({ status: parsed.data.status, internal_note: parsed.data.internal_note || null })
    .eq("id", parsed.data.id);
  revalidatePath(`/admin/leads/${parsed.data.id}`);
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { data: l } = await admin.supabase.from("leads").select("*").eq("id", id).maybeSingle();
  if (!l) notFound();

  return (
    <div className="max-w-2xl">
      <Link href="/admin" className="text-sm underline">← Demandes</Link>
      <h1 className="mt-3 text-2xl font-bold">{l.full_name}</h1>
      <dl className="mt-4 space-y-1 text-sm">
        <div><dt className="inline font-semibold">E-mail : </dt><dd className="inline">{l.email}</dd></div>
        <div><dt className="inline font-semibold">Téléphone : </dt><dd className="inline">{l.phone ?? "-"}</dd></div>
        <div><dt className="inline font-semibold">Organisation : </dt><dd className="inline">{l.organisation ?? "-"}</dd></div>
        <div><dt className="inline font-semibold">Secteur / besoin : </dt><dd className="inline">{l.sector} / {l.service}</dd></div>
        <div><dt className="inline font-semibold">Langue : </dt><dd className="inline">{l.locale}</dd></div>
      </dl>
      <p className="mt-4 whitespace-pre-wrap rounded border border-line bg-white p-4">{l.message}</p>
      <p className="mt-4"><Link className="rounded border border-ink px-4 py-2 font-semibold" href={`/admin/devis/nouveau?lead=${l.id}`}>Créer un devis</Link></p>
      <form action={update} className="mt-6 space-y-3">
        <input type="hidden" name="id" value={l.id} />
        <label htmlFor="status">Statut</label>
        <select id="status" name="status" defaultValue={l.status} className="block rounded border border-line bg-white px-3 py-2">
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <label htmlFor="note">Note interne</label>
        <textarea id="note" name="internal_note" rows={4} defaultValue={l.internal_note ?? ""} className="block w-full rounded border border-line bg-white px-3 py-2" />
        <button className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer</button>
      </form>
    </div>
  );
}
