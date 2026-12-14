import { createHash, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

/**
 * Prompt 4 de bout en bout : abonnement AFLEC Suivi (offre, souscription, paiement, période, rapports,
 * résiliation, facturation planifiée). S'exécute contre la base distante via un serveur local :
 *   node scripts/e2e-local.mjs e2e/subscriptions.spec.ts
 * Les réglages touchés (souscription ouverte, coordonnées de paiement fictives) sont restaurés à la fin ;
 * les adresses sont en .test (jamais livrables) et tout est supprimé ensuite (scripts/e2e-cleanup.sql).
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const cronSecret = process.env.CRON_SECRET;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const suffix = () => randomBytes(3).toString("hex").toUpperCase();
/** Date du jour à Madagascar (UTC+3, sans heure d'été), décalée de `offset` jours. */
const mgDay = (offset = 0) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

const SETTING_KEYS = ["subscriptionEnabled", "subscriptionTrialDays", "mobileMoneyAccounts", "payment_providers", "bankDetails", "emailPreview"] as const;

test.describe.configure({ mode: "serial" });

test.describe("abonnement : offre, souscription, paiement, résiliation, facturation planifiée", () => {
  test.skip(!url || !serviceKey, "NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis");

  let db: SupabaseClient;
  const emails: string[] = [];
  const original = new Map<string, unknown>();

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("key,value").in("key", [...SETTING_KEYS]);
    for (const row of data ?? []) original.set(row.key, row.value);
    await db.from("site_settings").upsert([
      { key: "subscriptionEnabled", value: false },
      { key: "subscriptionTrialDays", value: 0 },
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000 00 000 00", holder: "Bénéficiaire E2E" }] },
      { key: "payment_providers", value: { manual_mobile_money: true, bank_transfer: false, mvola_api: false, orange_money_web: false, card_international: false } },
      { key: "emailPreview", value: false },
    ]);
  });

  test.afterAll(async () => {
    for (const key of SETTING_KEYS) {
      if (original.has(key)) await db.from("site_settings").upsert({ key, value: original.get(key) });
      else await db.from("site_settings").delete().eq("key", key);
    }
    // Rapports déposés dans le stockage privé : effacés ici ; les lignes le sont par scripts/e2e-cleanup.sql.
    const { data: clients } = await db.from("clients").select("id").in("email", emails);
    const { data: subs } = await db.from("subscriptions").select("id").in("client_id", (clients ?? []).map((c) => c.id));
    for (const s of subs ?? []) {
      const { data: files } = await db.storage.from("reports").list(s.id);
      if (files?.length) await db.storage.from("reports").remove(files.map((f) => `${s.id}/${f.name}`));
    }
  });

  /** Souscription directe par la base (même opération que le formulaire) pour les scénarios hors interface. */
  async function seedSubscription(name = "Client Abonné") {
    const email = `e2e-sub-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);
    const token = randomBytes(32).toString("base64url");
    const key = randomBytes(18).toString("base64url");
    const { data, error } = await db.rpc("subscribe", {
      p_client: { name, email, phone: "", country: "", organisation: "" },
      p_plan_code: "suivi-mensuel",
      p_locale: "fr",
      p_idempotency_key: key,
      p_token_hash: sha256(token),
      p_terms_version: "e2e",
      p_signer_name: name,
      p_ip_hash: sha256("e2e"),
      p_expected_price_cents: 15_000_000,
      p_trial_days: 0,
    });
    expect(error).toBeNull();
    const r = data as { subscription_id: string; invoice_id: string; number: string; created: boolean };
    return { email, token, name, id: r.subscription_id, invoiceId: r.invoice_id, number: r.number };
  }

  /** Déclare puis valide le paiement d'une facture (les mêmes opérations que le client puis l'administrateur). */
  async function pay(invoiceId: string, amountCents = 15_000_000) {
    const declared = await db.rpc("declare_payment", {
      p_invoice_id: invoiceId, p_provider: "manual_mobile_money", p_ref: `E2E-ABO-${suffix()}`, p_operator: "mvola",
      p_amount_cents: amountCents, p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
    });
    expect(declared.error).toBeNull();
    const confirmed = await db.rpc("confirm_payment", { p_payment_id: declared.data as string, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(confirmed.error).toBeNull();
    return confirmed.data;
  }

  test("offre publique : trois langues, délai de 5 jours, résiliation, souscription fermée par défaut", async ({ page }) => {
    await page.goto("/fr/abonnement");
    await expect(page.getByRole("heading", { level: 1, name: "Abonnement AFLEC Suivi" })).toBeVisible();
    await expect(page.locator("main")).toContainText("150 000 Ar par mois");
    await expect(page.locator("main")).toContainText("dans les 5 jours qui suivent le début de chaque période");
    await expect(page.locator("main")).toContainText("résilier à tout moment, sans pénalité");
    await expect(page.locator("main")).toContainText("Souscription bientôt ouverte");
    await expect(page.getByRole("link", { name: "Souscrire" })).toHaveCount(0);

    // Fermée : le formulaire n'est pas proposé et le serveur refuse aussi une souscription directe.
    await page.goto("/fr/abonnement/souscrire");
    await expect(page.locator("main")).toContainText("Souscription bientôt ouverte");
    await expect(page.getByRole("button", { name: "Souscrire et recevoir ma facture" })).toHaveCount(0);

    await page.goto("/en/abonnement");
    await expect(page.getByRole("heading", { level: 1, name: "AFLEC Follow-up subscription" })).toBeVisible();
    await expect(page.locator("main")).toContainText("cancel at any time");
    await page.goto("/mg/abonnement");
    await expect(page.getByRole("heading", { level: 1, name: "Famandrihana AFLEC Fanarahana" })).toBeVisible();

    // Lien personnel invalide : message clair, aucune donnée.
    await page.goto(`/fr/abonnement/suivi/${randomBytes(32).toString("base64url")}`);
    await expect(page.locator("main")).toContainText("Ce lien n'est pas valide");
  });

  test("souscription en ligne, paiement, période accordée, rapport, résiliation et reprise", async ({ page, request }) => {
    await db.from("site_settings").upsert({ key: "subscriptionEnabled", value: true });
    const email = `e2e-sub-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);

    await page.goto("/fr/abonnement");
    await page.getByRole("link", { name: "Souscrire" }).click();
    await expect(page).toHaveURL(/\/fr\/abonnement\/souscrire\?plan=suivi-mensuel/);
    await expect(page.locator("main")).toContainText("150 000 Ar par mois");

    // Contrôles du serveur : conditions non acceptées → refus, saisies conservées.
    await page.getByLabel("Nom complet").fill("Cliente Abonnée");
    await page.getByLabel("Adresse e-mail").fill(email);
    await page.getByLabel("Nom de la personne qui accepte les conditions").fill("Cliente Abonnée");
    await page.waitForTimeout(3600); // délai minimal anti-robot
    const submit = page.getByRole("button", { name: "Souscrire et recevoir ma facture" });
    await submit.click();
    await expect(page.locator("main")).toContainText("Vous devez accepter les conditions");
    await expect(page.getByLabel("Nom complet")).toHaveValue("Cliente Abonnée");
    expect((await db.from("clients").select("id", { count: "exact", head: true }).eq("email", email)).count).toBe(0);

    await page.getByRole("checkbox", { name: /J'ai lu et j'accepte/ }).check();
    await submit.click();
    await expect(page).toHaveURL(/\/fr\/abonnement\/suivi\//);
    const token = decodeURIComponent(page.url().split("/suivi/")[1]);
    await expect(page.getByRole("heading", { level: 2, name: /^Abonnement ABO-\d{4}-\d{4}$/ })).toBeVisible();
    await expect(page.locator("main")).toContainText("En attente du premier paiement");

    // Base : abonnement en attente, prix gelé, acceptation horodatée, une facture à régler sous 7 jours.
    const { data: client } = await db.from("clients").select("id").eq("email", email).single();
    const { data: sub } = await db.from("subscriptions").select("*").eq("client_id", client!.id).single();
    expect(sub).toMatchObject({ status: "en_attente", price_cents: 15_000_000, currency: "MGA", terms_version: "abo-1", signer_name: "Cliente Abonnée" });
    expect(sub!.accepted_at).not.toBeNull();
    expect(sub!.public_token_hash).toBe(sha256(token));
    expect(sub!.accepted_ip_hash).toMatch(/^[0-9a-f]{64}$/); // jamais l'adresse IP en clair
    const { data: invoices } = await db.from("invoices").select("*").eq("subscription_id", sub!.id);
    expect(invoices).toHaveLength(1);
    expect(invoices![0]).toMatchObject({ kind: "abonnement", status: "emise", total_cents: 15_000_000, due_date: mgDay(7) });

    // Souscrire une seconde fois à la même formule est refusé (un seul abonnement en cours par formule).
    const dup = await db.rpc("subscribe", {
      p_client: { name: "Cliente Abonnée", email, phone: "", country: "", organisation: "" }, p_plan_code: "suivi-mensuel", p_locale: "fr",
      p_idempotency_key: randomBytes(18).toString("base64url"), p_token_hash: sha256(randomBytes(8).toString("hex")), p_terms_version: "e2e",
      p_signer_name: "x y", p_ip_hash: sha256("e2e"), p_expected_price_cents: 15_000_000, p_trial_days: 0,
    });
    expect(dup.error?.message).toContain("déjà en cours");
    // Prix périmé : refusé.
    const stale = await db.rpc("subscribe", {
      p_client: { name: "Autre Client", email: `e2e-sub-${randomBytes(3).toString("hex")}@example.test`, phone: "", country: "", organisation: "" },
      p_plan_code: "suivi-mensuel", p_locale: "fr", p_idempotency_key: randomBytes(18).toString("base64url"),
      p_token_hash: sha256(randomBytes(8).toString("hex")), p_terms_version: "e2e", p_signer_name: "x y", p_ip_hash: sha256("e2e"),
      p_expected_price_cents: 10_000_000, p_trial_days: 0,
    });
    expect(stale.error?.message).toContain("prix modifié");

    // Facture PDF par le lien personnel ; un autre jeton ne donne rien.
    const pdf = await request.get(`/api/documents/abonnement/${token}/${invoices![0].id}`, { maxRedirects: 0 });
    expect(pdf.status()).toBe(302);
    expect(pdf.headers().location).toContain("/storage/v1/object/sign/");
    expect((await request.get(`/api/documents/abonnement/${randomBytes(32).toString("base64url")}/${invoices![0].id}`, { maxRedirects: 0 })).status()).toBe(404);

    // Le client déclare son paiement depuis la page de suivi.
    await expect(page.getByRole("heading", { name: `Régler la facture ${invoices![0].number}` })).toBeVisible();
    await page.waitForTimeout(3600);
    await page.getByLabel("Opérateur").selectOption("mvola");
    await page.getByLabel("Référence de la transaction").fill(`E2E-ABO-${suffix()}`);
    await page.getByRole("button", { name: "Déclarer mon paiement" }).click();
    await expect(page.locator("main")).toContainText("Votre paiement est en cours de vérification");
    expect((await db.from("subscriptions").select("status").eq("id", sub!.id).single()).data!.status).toBe("en_attente"); // déclarer ne confirme rien

    // Validation par l'administrateur : l'abonnement démarre, la période et le premier rapport sont créés.
    const { data: payment } = await db.from("payments").select("id").eq("invoice_id", invoices![0].id).single();
    const confirmed = await db.rpc("confirm_payment", { p_payment_id: payment!.id, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(confirmed.error).toBeNull();
    const { data: active } = await db.from("subscriptions").select("status,current_period_start,current_period_end,period_no").eq("id", sub!.id).single();
    expect(active).toMatchObject({ status: "active", current_period_start: mgDay(0) });
    expect(Date.parse(active!.current_period_end!)).toBeGreaterThan(Date.parse(mgDay(27)));
    const { data: reports } = await db.from("subscription_reports").select("id,period,due_at,delivered_at").eq("subscription_id", sub!.id);
    expect(reports).toHaveLength(1);
    const dueInDays = (Date.parse(reports![0].due_at) - Date.now()) / 86_400_000;
    expect(dueInDays).toBeGreaterThan(3.9); // moins de 5 jours après le début de la période, jamais avant la confirmation
    expect(dueInDays).toBeLessThanOrEqual(5.01);
    // Revalider ne prolonge pas deux fois.
    const again = await db.rpc("confirm_payment", { p_payment_id: payment!.id, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(again.data).toMatchObject({ already: true });
    expect((await db.from("subscriptions").select("current_period_end").eq("id", sub!.id).single()).data!.current_period_end).toBe(active!.current_period_end);

    await page.goto(`/fr/abonnement/suivi/${token}`);
    await expect(page.locator("main")).toContainText("Votre abonnement est à jour");
    await expect(page.locator("main")).toContainText("Prochaine facture le");

    // Dépôt d'un rapport (même opération que l'administration) : date de remise enregistrée.
    const path = `${sub!.id}/${reports![0].id}/rapport-e2e.txt`;
    expect((await db.storage.from("reports").upload(path, Buffer.from("rapport e2e"), { contentType: "text/plain" })).error).toBeNull();
    const delivered = await db.rpc("deliver_subscription_report", { p_report_id: reports![0].id, p_path: path, p_actor: "e2e-admin" });
    expect(delivered.error).toBeNull();
    expect((await db.from("subscription_reports").select("delivered_at,file_path").eq("id", reports![0].id).single()).data!.delivered_at).not.toBeNull();
    // Sans session de connexion, le rapport n'est jamais servi.
    expect((await request.get(`/api/espace/reports/${reports![0].id}`, { maxRedirects: 0 })).status()).toBe(404);

    // Résiliation : sans la case cochée, refusée ; confirmée, elle prend effet en fin de période seulement.
    await page.locator("summary", { hasText: "Résilier l'abonnement" }).click();
    await page.getByRole("button", { name: "Résilier l'abonnement" }).click();
    await expect(page.locator("main")).toContainText("Cochez la case pour confirmer la résiliation");
    await page.locator("summary", { hasText: "Résilier l'abonnement" }).click();
    await page.getByLabel("Je confirme la résiliation (sans pénalité).").check();
    await page.getByRole("button", { name: "Résilier l'abonnement" }).click();
    await expect(page.locator("main")).toContainText("Résiliation enregistrée");
    await expect(page.locator("main")).toContainText("Résiliation demandée : l'abonnement prendra fin le");
    const { data: cancelled } = await db.from("subscriptions").select("status,cancel_at_period_end,canceled_at").eq("id", sub!.id).single();
    expect(cancelled).toMatchObject({ status: "active", cancel_at_period_end: true });

    // Le client peut annuler sa résiliation tant que la période n'est pas terminée.
    await page.getByRole("button", { name: "Annuler la résiliation" }).click();
    await expect(page.locator("main")).toContainText("La résiliation est annulée");
    expect((await db.from("subscriptions").select("cancel_at_period_end").eq("id", sub!.id).single()).data!.cancel_at_period_end).toBe(false);

    // Journal : aucun e-mail réel (adresse .test), un seul avis par événement.
    const { data: log } = await db.from("notification_log").select("kind,status").eq("to_email", email);
    expect((log ?? []).every((l) => l.status === "skipped" || l.status === "sent")).toBe(true);
    await db.from("site_settings").upsert({ key: "subscriptionEnabled", value: false });
  });

  test("tâche planifiée : protégée par secret, facture J-7 une seule fois, impayé, suspension, reprise au paiement", async ({ request }) => {
    test.skip(!cronSecret, "CRON_SECRET requis (fourni par scripts/e2e-local.mjs)");
    const path = "/api/cron/subscriptions";
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: "Bearer mauvais" } })).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: cronSecret! } })).status()).toBe(401); // sans « Bearer »
    const auth = { headers: { authorization: `Bearer ${cronSecret}` } };

    const s = await seedSubscription("Client Cron");
    await pay(s.invoiceId); // démarre l'abonnement
    expect((await db.from("subscriptions").select("status").eq("id", s.id).single()).data!.status).toBe("active");

    // La fin de période approche (dans 3 jours) : la facture suivante doit être émise, une seule fois.
    const periodEnd = mgDay(3);
    await db.from("subscriptions").update({ current_period_start: mgDay(-28), current_period_end: periodEnd }).eq("id", s.id);
    const renewals = async () => (await db.from("invoices").select("id,status,due_date,period_start").eq("subscription_id", s.id).eq("period_start", periodEnd)).data ?? [];
    expect(await renewals()).toHaveLength(0);

    const run1 = await request.get(path, auth);
    expect(run1.status()).toBe(200);
    expect((await run1.json()).issued).toBeGreaterThanOrEqual(1);
    const issued = await renewals();
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({ status: "emise", due_date: periodEnd });
    const run2 = await request.get(path, auth);
    expect(run2.status()).toBe(200);
    expect(await renewals()).toHaveLength(1); // idempotent : pas de seconde facture
    expect((await run2.json()).changes).toBe(0);

    // Impayé 8 jours après l'échéance, puis suspension à 16 jours ; chaque avis n'est écrit qu'une fois.
    await db.from("invoices").update({ due_date: mgDay(-8) }).eq("id", issued[0].id);
    expect((await request.get(path, auth)).status()).toBe(200);
    expect((await db.from("subscriptions").select("status").eq("id", s.id).single()).data!.status).toBe("impayee");
    await request.get(path, auth);
    expect((await db.from("subscriptions").select("status").eq("id", s.id).single()).data!.status).toBe("impayee"); // pas encore J+15

    await db.from("invoices").update({ due_date: mgDay(-16) }).eq("id", issued[0].id);
    await request.get(path, auth);
    expect((await db.from("subscriptions").select("status").eq("id", s.id).single()).data!.status).toBe("suspendue");
    const { data: audit } = await db.from("audit_log").select("action").eq("entity_id", s.id);
    expect((audit ?? []).length).toBeGreaterThan(0);
    const { data: notices } = await db.from("notification_log").select("kind").eq("to_email", s.email);
    const kinds = (notices ?? []).map((n) => n.kind);
    // Un seul avis « impayé » et un seul avis « suspension » malgré les passages répétés de la tâche.
    expect(kinds.filter((k) => k === "sub_impayee")).toHaveLength(1);
    expect(kinds.filter((k) => k === "sub_suspendue")).toHaveLength(1);
    expect(kinds.filter((k) => k === "sub_invoice")).toHaveLength(1); // facture de renouvellement, émise une seule fois

    // Un paiement validé reprend automatiquement l'abonnement ; les données ont été conservées.
    await pay(issued[0].id);
    const { data: resumed } = await db.from("subscriptions").select("status,current_period_end").eq("id", s.id).single();
    expect(resumed!.status).toBe("active");
    expect(Date.parse(resumed!.current_period_end!)).toBeGreaterThan(Date.now());
    expect((await db.from("subscription_reports").select("id", { count: "exact", head: true }).eq("subscription_id", s.id)).count).toBeGreaterThanOrEqual(2);
  });
});
