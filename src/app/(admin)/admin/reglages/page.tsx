import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminUser } from "@/lib/supabase/server";
import { parseSettings } from "@/lib/settings";
import { MOBILE_OPERATORS, OPERATOR_LABELS, parsePaymentSettings, parseProviderFlags } from "@/lib/payments/config";
import { resetEmailPreviewCache } from "@/lib/resend/preview";

const schema = z.object({
  showPrices: z.boolean(),
  showEur: z.boolean(),
  eurRate: z.number().positive().max(1_000_000).nullable(),
  orderingEnabled: z.boolean(),
  depositPercent: z.number().int().min(0).max(100),
  subscriptionEnabled: z.boolean(),
  subscriptionTrialDays: z.number().int().min(0).max(30),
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
    subscriptionEnabled: formData.get("subscriptionEnabled") === "on",
    subscriptionTrialDays: Number(String(formData.get("subscriptionTrialDays") ?? "0").trim() || "0"),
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

const text = z.string().trim().max(120);
const phone = z.string().trim().max(40);

/** Paiements : numéros mobile money, coordonnées bancaires, moyens activés, prévisualisation des e-mails. */
async function savePayments(formData: FormData) {
  "use server";
  const admin = await getAdminUser();
  if (!admin) redirect("/admin/login");

  const accounts: { operator: string; number: string; holder: string }[] = [];
  for (const op of MOBILE_OPERATORS) {
    const number = phone.safeParse(formData.get(`mm_${op}_number`) ?? "");
    const holder = text.safeParse(formData.get(`mm_${op}_holder`) ?? "");
    if (!number.success || !holder.success) redirect("/admin/reglages?error=payments");
    if (number.data && holder.data) accounts.push({ operator: op, number: number.data, holder: holder.data });
  }
  const bank = {
    bankName: text.safeParse(formData.get("bank_name") ?? ""),
    accountHolder: text.safeParse(formData.get("bank_holder") ?? ""),
    iban: text.safeParse(formData.get("bank_iban") ?? ""),
    bic: text.safeParse(formData.get("bank_bic") ?? ""),
    accountNumber: text.safeParse(formData.get("bank_account") ?? ""),
  };
  if (Object.values(bank).some((v) => !v.success)) redirect("/admin/reglages?error=payments");

  // Les fournisseurs en ligne (squelettes) ne s'activent pas depuis cet écran : on conserve leur valeur.
  const { data: current } = await admin.supabase.from("site_settings").select("value").eq("key", "payment_providers").maybeSingle();
  const flags = {
    ...parseProviderFlags(current?.value),
    manual_mobile_money: formData.get("manual_mobile_money") === "on",
    bank_transfer: formData.get("bank_transfer") === "on",
  };
  const now = new Date().toISOString();
  const rows = [
    { key: "payment_providers", value: flags },
    { key: "mobileMoneyAccounts", value: accounts },
    { key: "bankDetails", value: Object.fromEntries(Object.entries(bank).map(([k, v]) => [k, v.success ? v.data : ""])) },
    { key: "emailPreview", value: formData.get("emailPreview") === "on" },
  ].map((r) => ({ ...r, value: r.value as never, updated_at: now }));
  const { error } = await admin.supabase.from("site_settings").upsert(rows, { onConflict: "key" });
  if (error) redirect("/admin/reglages?error=payments");
  resetEmailPreviewCache();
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
  const pay = parsePaymentSettings(data ?? []);
  const account = (op: string) => pay.mobileMoney.find((a) => a.operator === op);
  const inputCls = "mt-1 block w-full rounded border border-line bg-white px-3 py-2";

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold">Réglages du site</h1>
      {saved ? <p role="status" className="mt-3 rounded border border-grow bg-white p-3 text-sm">Réglages enregistrés.</p> : null}
      {error === "payments" ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">Coordonnées de paiement invalides (champs trop longs).</p> : null}
      {error && error !== "payments" ? <p role="alert" className="mt-3 rounded border border-ochre bg-white p-3 text-sm">Valeurs invalides : le taux doit être un nombre positif et l&apos;acompte un entier de 0 à 100.</p> : null}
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
        <fieldset className="space-y-4 rounded border border-line bg-white p-4">
          <legend className="px-1 font-semibold">Abonnement AFLEC Suivi</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="subscriptionEnabled" defaultChecked={s.subscriptionEnabled} className="mt-1" />
            <span>
              <strong>Ouvrir la souscription en ligne</strong>
              <span className="block text-sm text-muted">À n&apos;activer qu&apos;après validation juridique des conditions de l&apos;abonnement, et une fois la facturation planifiée (voir docs/STATUS.md) ; les moyens de paiement doivent être renseignés plus bas.</span>
            </span>
          </label>
          <div>
            <label htmlFor="subscriptionTrialDays" className="font-semibold">Essai offert avant la première facture (jours)</label>
            <input id="subscriptionTrialDays" name="subscriptionTrialDays" inputMode="numeric" defaultValue={s.subscriptionTrialDays} className="mt-1 block w-24 rounded border border-line bg-white px-3 py-2" />
            <p className="mt-1 text-sm text-muted">0 = pas d&apos;essai (par défaut). De 1 à 30 : « diagnostic offert puis abonnement » ; la première facture n&apos;est due qu&apos;à la fin de l&apos;essai.</p>
          </div>
        </fieldset>
        <button type="submit" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer</button>
      </form>

      <h2 className="mt-12 text-xl font-bold">Paiements</h2>
      <p className="mt-1 text-sm text-muted">
        Ces coordonnées sont montrées seulement aux clients qui ont une facture à régler : elles ne sont jamais écrites dans le code ni lisibles par l&apos;API publique.
      </p>
      <form action={savePayments} className="mt-4 space-y-5">
        <fieldset className="space-y-3 rounded border border-line bg-white p-4">
          <legend className="px-1 font-semibold">Mobile money (paiement manuel, validé par vous)</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="manual_mobile_money" defaultChecked={pay.providers.manual_mobile_money} className="mt-1" />
            <span><strong>Proposer le mobile money</strong><span className="block text-sm text-muted">Un opérateur sans numéro ni bénéficiaire n&apos;est pas proposé.</span></span>
          </label>
          {MOBILE_OPERATORS.map((op) => (
            <div key={op} className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`mm_${op}_number`} className="font-semibold">{OPERATOR_LABELS[op]} : numéro</label>
                <input id={`mm_${op}_number`} name={`mm_${op}_number`} defaultValue={account(op)?.number ?? ""} maxLength={40} inputMode="tel" className={inputCls} />
              </div>
              <div>
                <label htmlFor={`mm_${op}_holder`} className="font-semibold">{OPERATOR_LABELS[op]} : nom du bénéficiaire</label>
                <input id={`mm_${op}_holder`} name={`mm_${op}_holder`} defaultValue={account(op)?.holder ?? ""} maxLength={120} className={inputCls} />
              </div>
            </div>
          ))}
        </fieldset>

        <fieldset className="space-y-3 rounded border border-line bg-white p-4">
          <legend className="px-1 font-semibold">Virement bancaire</legend>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="bank_transfer" defaultChecked={pay.providers.bank_transfer} className="mt-1" />
            <span><strong>Proposer le virement</strong><span className="block text-sm text-muted">Exige un titulaire et un IBAN ou un numéro de compte. La référence de facture est demandée au client.</span></span>
          </label>
          <div><label htmlFor="bank_name" className="font-semibold">Banque</label><input id="bank_name" name="bank_name" defaultValue={pay.bank?.bankName ?? ""} maxLength={120} className={inputCls} /></div>
          <div><label htmlFor="bank_holder" className="font-semibold">Titulaire du compte</label><input id="bank_holder" name="bank_holder" defaultValue={pay.bank?.accountHolder ?? ""} maxLength={120} className={inputCls} /></div>
          <div><label htmlFor="bank_iban" className="font-semibold">IBAN</label><input id="bank_iban" name="bank_iban" defaultValue={pay.bank?.iban ?? ""} maxLength={120} className={inputCls} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="bank_bic" className="font-semibold">BIC / SWIFT</label><input id="bank_bic" name="bank_bic" defaultValue={pay.bank?.bic ?? ""} maxLength={120} className={inputCls} /></div>
            <div><label htmlFor="bank_account" className="font-semibold">Numéro de compte</label><input id="bank_account" name="bank_account" defaultValue={pay.bank?.accountNumber ?? ""} maxLength={120} className={inputCls} /></div>
          </div>
        </fieldset>

        <fieldset className="space-y-2 rounded border border-line bg-white p-4">
          <legend className="px-1 font-semibold">Paiement en ligne (non disponible)</legend>
          <p className="text-sm text-muted">MVola (API), Orange Money (web) et carte internationale sont des squelettes désactivés : ils exigent un compte marchand et des identifiants que vous devez obtenir (voir docs/PAYMENTS.md). Ils ne s&apos;activent pas depuis cet écran.</p>
        </fieldset>

        <label className="flex items-start gap-3">
          <input type="checkbox" name="emailPreview" defaultChecked={pay.emailPreview} className="mt-1" />
          <span>
            <strong>Mode prévisualisation des e-mails</strong>
            <span className="block text-sm text-muted">Coché : aucun e-mail ne part (devis, paiements, relances, newsletter) ; les envois sont seulement journalisés dans Paiements.</span>
          </span>
        </label>
        <button type="submit" className="rounded bg-ink px-4 py-2 font-semibold text-paper">Enregistrer les paiements</button>
      </form>
    </div>
  );
}
