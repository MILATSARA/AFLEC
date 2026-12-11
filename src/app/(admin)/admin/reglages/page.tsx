import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { parseSettings } from "@/lib/settings";

const schema = z.object({
  showPrices: z.boolean(),
  showEur: z.boolean(),
  eurRate: z.number().positive().max(1_000_000).nullable(),
  orderingEnabled: z.boolean(),
  depositPercent: z.number().int().min(0).max(100),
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
    orderingEnabled: formData.get("orderingEnabled") === "on",
    depositPercent: Number(String(formData.get("depositPercent") ?? "50").trim()),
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
      {error ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">Valeurs invalides : le taux doit être un nombre positif et l&apos;acompte un entier de 0 à 100.</p> : null}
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
        <fieldset className="space-y-4 rounded border border-line bg-white p-4">
          <legend className="px-1 font-semibold">Commande en ligne</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="orderingEnabled" defaultChecked={s.orderingEnabled} className="mt-1" />
            <span>
              <strong>Ouvrir la commande en ligne</strong>
              <span className="block text-sm text-muted">À n&apos;activer qu&apos;après validation des CGV et du gabarit de contrat par un juriste, et une fois le règlement de l&apos;acompte organisé.</span>
            </span>
          </label>
          <div>
            <label htmlFor="depositPercent" className="font-semibold">Acompte à la signature (%)</label>
            <input id="depositPercent" name="depositPercent" inputMode="numeric" defaultValue={s.depositPercent} className="mt-1 block w-24 rounded border border-line bg-white px-3 py-2" />
            <p className="mt-1 text-sm text-muted">Entier de 0 à 100. S&apos;applique aux nouveaux devis acceptés et aux nouvelles commandes.</p>
          </div>
        </fieldset>
        <button type="submit" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer</button>
      </form>
    </div>
  );
}
