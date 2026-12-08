import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { parseSettings } from "@/lib/settings";

const schema = z.object({
  showPrices: z.boolean(),
  showEur: z.boolean(),
  eurRate: z.number().positive().max(1_000_000).nullable(),
});

async function save(formData: FormData) {
  "use server";
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const rawRate = String(formData.get("eurRate") ?? "").trim().replace(",", ".").replace(/\s/g, "");
  const parsed = schema.safeParse({
    showPrices: formData.get("showPrices") === "on",
    showEur: formData.get("showEur") === "on",
    eurRate: rawRate === "" ? null : Number(rawRate),
  });
  if (!parsed.success) redirect("/admin/reglages?error=1");
  const now = new Date().toISOString();
  const rows = (Object.entries(parsed.data) as [string, unknown][]).map(([key, value]) => ({
    key,
    value: value as never,
    updated_at: now,
  }));
  const { error } = await admin.supabase.from("site_settings").upsert(rows, { onConflict: "key" });
  if (error) redirect("/admin/reglages?error=1");
  // Les prix s'affichent sur des pages mises en cache : on les régénère tout de suite.
  revalidatePath("/", "layout");
  redirect("/admin/reglages?saved=1");
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");
  const { saved, error } = await searchParams;
  const { data } = await admin.supabase.from("site_settings").select("key,value");
  const s = parseSettings(data ?? []);

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold">Réglages du site</h1>
      {saved ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">Réglages enregistrés.</p> : null}
      {error ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">Valeurs invalides : le taux doit être un nombre positif.</p> : null}
      <form action={save} className="mt-6 space-y-5">
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showPrices" defaultChecked={s.showPrices} className="mt-1" />
          <span>
            <strong>Afficher les prix</strong>
            <span className="block text-sm text-muted">Décoché : « Sur devis » s&apos;affiche à la place des montants.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="showEur" defaultChecked={s.showEur} className="mt-1" />
          <span>
            <strong>Afficher l&apos;équivalent en euros</strong>
            <span className="block text-sm text-muted">Nécessite un taux ci-dessous ; sans taux, rien n&apos;est affiché.</span>
          </span>
        </label>
        <div>
          <label htmlFor="eurRate" className="font-semibold">Taux : Ariary pour 1 euro</label>
          <input
            id="eurRate"
            name="eurRate"
            inputMode="decimal"
            defaultValue={s.eurRate ?? ""}
            className="mt-1 block w-48 rounded border border-line bg-white px-3 py-2"
          />
          <p className="mt-1 text-sm text-muted">Saisi par vous : aucun taux n&apos;est codé en dur dans le site.</p>
        </div>
        <button type="submit" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer</button>
      </form>
    </div>
  );
}
