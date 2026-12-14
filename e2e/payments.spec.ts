import { createHash, createHmac, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

/**
 * Prompt 3 de bout en bout : paiement manuel, validation, démarrage de l'horloge, webhook signé, rappels,
 * protections d'accès. S'exécute contre la base distante via un serveur local :
 *   node scripts/e2e-local.mjs e2e/payments.spec.ts
 * Toutes les adresses sont en .test (jamais livrables) et tout est supprimé ensuite (scripts/e2e-cleanup.sql).
 *
 * Deuxième groupe (espace client et administration, avec connexion) : il crée des comptes de connexion factices
 * @example.test chez Supabase Auth. Il est ignoré par défaut ; pour le lancer, après accord du propriétaire :
 *   E2E_AUTH=1 node scripts/e2e-local.mjs e2e/payments.spec.ts
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET_MVOLA_API;
const cronSecret = process.env.CRON_SECRET;
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const suffix = () => randomBytes(3).toString("hex").toUpperCase();
const NULL_UUID = "00000000-0000-4000-8000-000000000000";
// PNG de 1 pixel : une vraie image, reconnue sur son contenu par le serveur.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const SETTING_KEYS = ["mobileMoneyAccounts", "payment_providers", "bankDetails", "emailPreview"] as const;

test.describe.configure({ mode: "serial" });

test.describe("paiements : parcours manuel, webhook, rappels et protections", () => {
  test.skip(!url || !serviceKey, "NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis");

  let db: SupabaseClient;
  const emails: string[] = [];
  const original = new Map<string, unknown>();

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("key,value").in("key", [...SETTING_KEYS]);
    for (const row of data ?? []) original.set(row.key, row.value);
    // Coordonnées FICTIVES, uniquement pendant le test : restaurées à la fin.
    await db.from("site_settings").upsert([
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
    // Le reste (clients, commandes, factures, paiements, projets, journaux) est supprimé par scripts/e2e-cleanup.sql,
    // lancé par scripts/e2e-local.mjs : les triggers d'immutabilité interdisent de le faire par l'API.
    // Seules les pièces jointes des clients de test sont effacées du stockage.
    const { data: clients } = await db.from("clients").select("id").in("email", emails);
    const { data: invoices } = await db.from("invoices").select("id").in("client_id", (clients ?? []).map((c) => c.id));
    const { data: proofs } = await db.from("payments").select("proof_path").in("invoice_id", (invoices ?? []).map((i) => i.id)).not("proof_path", "is", null);
    const paths = (proofs ?? []).map((p) => p.proof_path as string);
    if (paths.length) await db.storage.from("payment-proofs").remove(paths);
  });

  async function seedOrder(name = "Client Paiement", daysOverdue = 0) {
    const email = `e2e-pay-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);
    const token = newToken();
    const { data, error } = await db.rpc("create_order", {
      p_client: { name, email, phone: "", country: "", organisation: "" },
      p_items: [{ code: "diagnostic", qty: 1 }],
      p_brief: { goal: "x".repeat(25), dataDescription: "y".repeat(15), sector: "autre", organisation: "", dataLink: "" },
      p_locale: "fr",
      p_idempotency_key: randomBytes(18).toString("base64url"),
      p_token_hash: sha256(token),
      p_terms_version: "e2e",
      p_body: { reference: "__ORDER_NUMBER__", clauses: [] },
      p_signer_name: name,
      p_ip_hash: sha256("e2e"),
      p_deposit_percent: 50,
      p_expected_total_cents: 50_000_000,
    });
    expect(error).toBeNull();
    const r = data as { order_id: string; contract_id: string; invoice_id: string };
    const { data: invoice } = await db.from("invoices").select("number,total_cents,client_id").eq("id", r.invoice_id).single();
    if (daysOverdue > 0) await db.from("invoices").update({ due_date: isoDay(-daysOverdue) }).eq("id", r.invoice_id);
    return {
      email,
      token,
      name,
      orderId: r.order_id,
      contractId: r.contract_id,
      invoiceId: r.invoice_id,
      invoiceNumber: invoice!.number as string,
      totalCents: invoice!.total_cents as number,
      clientId: invoice!.client_id as string,
    };
  }

  test("paiement manuel : déclaration, contrôles du serveur, validation, horloge, projet en cours", async ({ page }) => {
    const o = await seedOrder();
    expect(o.totalCents).toBe(25_000_000); // acompte de 50 % sur 500 000 Ar

    // Avant l'acompte : projet créé à la signature, horloge arrêtée.
    const { data: before } = await db.from("projects").select("id,status").eq("contract_id", o.contractId).single();
    expect(before!.status).toBe("en_attente_acompte");

    await page.goto(`/fr/commande/${o.token}`);
    await expect(page.getByRole("heading", { name: `Régler la facture ${o.invoiceNumber}` })).toBeVisible();
    await expect(page.locator("main")).toContainText("000 00 000 00");
    await expect(page.locator("main")).toContainText("Bénéficiaire E2E");
    await expect(page.locator("main")).toContainText("250 000 Ar");
    await expect(page.locator("main")).toContainText("Lot 1 : démarre à la réception de l'acompte");

    await page.waitForTimeout(3600); // délai minimal anti-robot
    const ref = `E2E-MV-${suffix()}`;
    const submit = page.getByRole("button", { name: "Déclarer mon paiement" });

    // 1. Référence trop courte : refus côté serveur, saisies conservées.
    await page.getByLabel("Opérateur").selectOption("mvola");
    await page.getByLabel("Référence de la transaction").fill("ab");
    await submit.click();
    await expect(page.locator("main")).toContainText("La référence est trop courte");
    await expect(page.getByLabel("Référence de la transaction")).toHaveValue("ab");

    // 2. Fichier déguisé (HTML nommé .png) : reconnu sur son contenu, refusé, rien n'est enregistré.
    await page.getByLabel("Référence de la transaction").fill(ref);
    await page.getByLabel("Capture d'écran ou reçu").setInputFiles({ name: "capture.png", mimeType: "image/png", buffer: Buffer.from("<html><script>alert(1)</script></html>") });
    await submit.click();
    await expect(page.locator("main")).toContainText("Format non accepté");
    expect((await db.from("payments").select("id", { count: "exact", head: true }).eq("provider_ref", ref)).count).toBe(0);

    // 3. Montant supérieur au reste dû : refusé.
    await page.getByLabel("Capture d'écran ou reçu").setInputFiles([]);
    await page.getByLabel("Montant payé").fill("999999999");
    await submit.click();
    await expect(page.locator("main")).toContainText("Montant invalide");
    expect((await db.from("payments").select("id", { count: "exact", head: true }).eq("invoice_id", o.invoiceId)).count).toBe(0);

    // 4. Déclaration valide avec capture d'écran.
    await page.getByLabel("Montant payé").fill("250000");
    await page.getByLabel("Message pour AFLEC").fill("Envoyé depuis mon téléphone.");
    await page.getByLabel("Capture d'écran ou reçu").setInputFiles({ name: "capture.png", mimeType: "image/png", buffer: PNG });
    await submit.click();
    await expect(page.locator("main")).toContainText("Votre paiement est en cours de vérification");

    const { data: pays } = await db.from("payments").select("*").eq("invoice_id", o.invoiceId);
    expect(pays).toHaveLength(1);
    const pay = pays![0];
    expect(pay).toMatchObject({ provider: "manual_mobile_money", operator: "mvola", status: "en_verification", amount_cents: 25_000_000, currency: "MGA", provider_ref: ref });
    expect(pay.ip_hash).toMatch(/^[0-9a-f]{64}$/); // jamais l'adresse IP en clair
    expect(pay.payer_note).toBe("Envoyé depuis mon téléphone.");
    expect(pay.proof_path).toBeTruthy();
    const proof = await db.storage.from("payment-proofs").download(pay.proof_path!);
    expect(proof.error).toBeNull();
    expect(Buffer.from(await proof.data!.arrayBuffer()).subarray(0, 4).toString("hex")).toBe("89504e47");

    // Déclarer ne confirme rien : facture ouverte, acompte non reçu, horloge arrêtée.
    expect((await db.from("invoices").select("status").eq("id", o.invoiceId).single()).data!.status).toBe("emise");
    const { data: c0 } = await db.from("contracts").select("deposit_received_at,clock_start_at").eq("id", o.contractId).single();
    expect(c0).toEqual({ deposit_received_at: null, clock_start_at: null });

    // 5. La même référence ne se déclare pas deux fois.
    await page.goto(`/fr/commande/${o.token}`);
    await expect(page.locator("main")).toContainText("En cours de vérification");
    await page.waitForTimeout(3600);
    await page.getByLabel("Opérateur").selectOption("mvola");
    await page.getByLabel("Référence de la transaction").fill(ref);
    await page.getByLabel("Montant payé").fill("1000");
    await submit.click();
    await expect(page.locator("main")).toContainText("déjà été déclarée");

    // 6. Validation par l'administrateur (la même opération que le bouton « Valider le paiement »).
    const confirmed = await db.rpc("confirm_payment", { p_payment_id: pay.id, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(confirmed.error).toBeNull();
    expect(confirmed.data).toMatchObject({ invoice_paid: true, deposit_started: true });

    const { data: contract } = await db.from("contracts").select("signed_at,deposit_received_at,clock_start_at").eq("id", o.contractId).single();
    expect(contract!.deposit_received_at).not.toBeNull();
    expect(Date.parse(contract!.clock_start_at!)).toBe(Math.max(Date.parse(contract!.signed_at!), Date.parse(contract!.deposit_received_at!)));
    const { data: lots } = await db.from("contract_lots").select("lot_no,due_at,delivery_days").eq("contract_id", o.contractId).order("lot_no");
    expect(lots![0].delivery_days).toBeLessThanOrEqual(5);
    expect(Date.parse(lots![0].due_at!) - Date.parse(contract!.clock_start_at!)).toBe(lots![0].delivery_days * 86_400_000);
    const { data: project } = await db.from("projects").select("status").eq("contract_id", o.contractId).single();
    expect(project!.status).toBe("en_cours");
    expect((await db.from("invoices").select("status").eq("id", o.invoiceId).single()).data!.status).toBe("payee");

    // Revalider ne change rien (idempotence) ; plus aucune déclaration possible sur une facture soldée.
    const again = await db.rpc("confirm_payment", { p_payment_id: pay.id, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(again.data).toMatchObject({ already: true });
    expect((await db.from("contracts").select("deposit_received_at").eq("id", o.contractId).single()).data!.deposit_received_at).toBe(contract!.deposit_received_at);

    await page.goto(`/fr/commande/${o.token}`);
    await expect(page.locator("main")).toContainText("Cette facture est réglée");
    await expect(page.locator("main")).not.toContainText("démarre à la réception de l'acompte");
    await expect(page.getByRole("button", { name: "Déclarer mon paiement" })).toHaveCount(0);
  });

  test("paiement rejeté : le client en est informé et peut redéclarer avec la même référence", async ({ page }) => {
    const o = await seedOrder("Client Rejet");
    const ref = `E2E-OM-${suffix()}`;
    const declared = await db.rpc("declare_payment", {
      p_invoice_id: o.invoiceId, p_provider: "manual_mobile_money", p_ref: ref, p_operator: "orange_money",
      p_amount_cents: 25_000_000, p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
    });
    expect(declared.error).toBeNull();
    const rejected = await db.rpc("reject_payment", { p_payment_id: declared.data as string, p_reason: "Montant non reçu sur le compte", p_actor: "e2e-admin" });
    expect(rejected.error).toBeNull();

    await page.goto(`/fr/commande/${o.token}`);
    await expect(page.locator("main")).toContainText("Non validé");
    await expect(page.locator("main")).toContainText("Montant non reçu sur le compte");
    expect((await db.from("projects").select("status").eq("contract_id", o.contractId).single()).data!.status).toBe("en_attente_acompte");

    const retry = await db.rpc("declare_payment", {
      p_invoice_id: o.invoiceId, p_provider: "manual_mobile_money", p_ref: ref, p_operator: "orange_money",
      p_amount_cents: 25_000_000, p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
    });
    expect(retry.error).toBeNull();
  });

  test("interface trilingue : le panneau de paiement et la connexion existent en français, anglais et malgache", async ({ page }) => {
    const o = await seedOrder("Client Langues");
    await page.goto(`/en/commande/${o.token}`);
    await expect(page.getByRole("heading", { name: `Pay invoice ${o.invoiceNumber}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Declare my payment" })).toBeVisible();
    await page.goto(`/mg/commande/${o.token}`);
    await expect(page.getByRole("heading", { name: `Handoa ny faktiora ${o.invoiceNumber}` })).toBeVisible();
    for (const [locale, title] of [
      ["fr", "Connexion à votre espace client"],
      ["en", "Sign in to your client area"],
      ["mg", "Hiditra amin'ny toeran'ny mpanjifa"],
    ] as const) {
      await page.goto(`/${locale}/espace/connexion`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);
    }
    // Le pied de page mène à l'espace client.
    await page.goto("/fr");
    await page.getByRole("contentinfo").getByRole("link", { name: "Espace client" }).click();
    await expect(page).toHaveURL(/\/fr\/espace\/connexion$/);
  });

  test("webhook : désactivé par défaut, signature vérifiée, idempotent, journalisé", async ({ request }) => {
    test.skip(!webhookSecret, "PAYMENT_WEBHOOK_SECRET_MVOLA_API requis (fourni par scripts/e2e-local.mjs)");
    const path = "/api/webhooks/payments/mvola_api";
    const sign = (raw: string, secret = webhookSecret!) => createHmac("sha256", secret).update(raw).digest("hex");
    const post = (raw: string, signature: string | null) =>
      request.post(path, { data: raw, headers: { "content-type": "application/json", ...(signature ? { "x-aflec-signature": signature } : {}) } });

    const o = await seedOrder("Client Webhook");
    const providerRef = `E2E-API-${suffix()}`; // les références sont stockées en majuscules
    const eventId = `e2e-evt-${suffix()}`;
    const { data: row, error } = await db
      .from("payments")
      .insert({ invoice_id: o.invoiceId, provider: "mvola_api", provider_ref: providerRef, amount_cents: o.totalCents, currency: "MGA", status: "en_attente" })
      .select("id")
      .single();
    expect(error).toBeNull();
    const body = (over: Record<string, unknown> = {}) =>
      JSON.stringify({ event_id: eventId, provider_ref: providerRef, status: "confirme", amount_cents: o.totalCents, currency: "MGA", ...over });

    // Fournisseur désactivé : le point d'entrée n'existe pas, même avec une signature correcte.
    expect((await post(body(), sign(body()))).status()).toBe(404);
    expect((await request.get(path)).status()).toBe(404);
    expect((await request.post("/api/webhooks/payments/inconnu", { data: "{}" })).status()).toBe(404);
    expect((await request.post("/api/webhooks/payments/bank_transfer", { data: "{}" })).status()).toBe(404);

    // Activé : signature absente, fausse, ou corps modifié → 401, aucun effet.
    await db.from("site_settings").upsert({ key: "payment_providers", value: { manual_mobile_money: true, mvola_api: true } });
    expect((await post(body(), null)).status()).toBe(401);
    expect((await post(body(), sign(body(), "mauvais-secret"))).status()).toBe(401);
    expect((await post(body({ amount_cents: 1 }), sign(body()))).status()).toBe(401);
    expect((await db.from("payments").select("status").eq("id", row!.id).single()).data!.status).toBe("en_attente");
    expect((await db.from("webhook_events").select("id", { count: "exact", head: true }).eq("event_id", eventId)).count).toBe(0);

    // Corps signé mais mal formé, ou paiement inconnu.
    const bad = JSON.stringify({ event_id: "x" });
    expect((await post(bad, sign(bad))).status()).toBe(400);
    const unknown = body({ event_id: `${eventId}-unknown`, provider_ref: "ref-inconnue" });
    expect((await post(unknown, sign(unknown))).status()).toBe(202);

    // Montant différent de celui attendu : rien n'est confirmé, un humain tranche.
    const wrong = body({ event_id: `${eventId}-wrong`, amount_cents: 100 });
    expect((await post(wrong, sign(wrong))).status()).toBe(202);
    expect((await db.from("payments").select("status").eq("id", row!.id).single()).data!.status).toBe("en_verification");
    await db.from("payments").update({ status: "en_attente" }).eq("id", row!.id);

    // Événement valide : paiement confirmé, facture soldée, horloge démarrée, projet en cours.
    const good = body();
    const first = await post(good, sign(good));
    expect(first.status()).toBe(200);
    expect((await db.from("payments").select("status,confirmed_by").eq("id", row!.id).single()).data).toEqual({ status: "confirme", confirmed_by: "webhook" });
    expect((await db.from("invoices").select("status").eq("id", o.invoiceId).single()).data!.status).toBe("payee");
    expect((await db.from("projects").select("status").eq("contract_id", o.contractId).single()).data!.status).toBe("en_cours");
    const { data: started } = await db.from("contracts").select("deposit_received_at").eq("id", o.contractId).single();

    // Rejeu du même événement : accepté sans rien refaire.
    const replay = await post(good, sign(good));
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toEqual({ duplicate: true });
    expect((await db.from("webhook_events").select("id", { count: "exact", head: true }).eq("provider", "mvola_api").eq("event_id", eventId)).count).toBe(1);
    expect((await db.from("webhook_events").select("outcome").eq("event_id", eventId).single()).data!.outcome).toBe("applied");
    expect((await db.from("contracts").select("deposit_received_at").eq("id", o.contractId).single()).data!.deposit_received_at).toBe(started!.deposit_received_at);

    // Notifications du client après la réponse : acompte reçu et démarrage du projet, journalisés une fois chacun,
    // jamais envoyés pour de bon vers une adresse .test.
    await expect
      .poll(async () => ((await db.from("notification_log").select("kind,status").eq("to_email", o.email).order("kind")).data ?? []), { timeout: 30_000 })
      .toEqual([
        { kind: "deposit_received", status: "skipped" },
        { kind: "project_started", status: "skipped" },
      ]);

    // Un corps trop gros est refusé avant tout calcul.
    const huge = "x".repeat(70 * 1024);
    expect((await post(huge, sign(huge))).status()).toBe(413);
  });

  test("relances de factures échues : trois niveaux, une seule fois chacun, tâche protégée par secret", async ({ request }) => {
    test.skip(!cronSecret, "CRON_SECRET requis (fourni par scripts/e2e-local.mjs)");
    const path = "/api/cron/reminders";
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: "Bearer mauvais" } })).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: cronSecret! } })).status()).toBe(401); // sans « Bearer »

    const late = await seedOrder("Client Retard", 20); // échue depuis 20 jours : niveau 3
    const fresh = await seedOrder("Client Récent", 3); // échue depuis 3 jours : niveau 1
    const notYet = await seedOrder("Client Dans les temps", 0);
    await db.from("invoices").update({ due_date: isoDay(+5) }).eq("id", notYet.invoiceId);

    const auth = { headers: { authorization: `Bearer ${cronSecret}` } };
    const run1 = await request.get(path, auth);
    expect(run1.status()).toBe(200);
    expect(run1.headers()["cache-control"]).toContain("no-store");

    const logFor = async (invoiceId: string) =>
      (await db.from("notification_log").select("level,status,to_email").eq("kind", "invoice_reminder").eq("entity_id", invoiceId)).data ?? [];
    expect(await logFor(late.invoiceId)).toEqual([{ level: 3, status: "skipped", to_email: late.email }]); // adresse .test : jamais envoyé
    expect(await logFor(fresh.invoiceId)).toEqual([{ level: 1, status: "skipped", to_email: fresh.email }]);
    expect(await logFor(notYet.invoiceId)).toEqual([]);

    // Seconde exécution : rien de nouveau.
    const run2 = await request.get(path, auth);
    expect(run2.status()).toBe(200);
    expect((await logFor(late.invoiceId)).length).toBe(1);
    expect((await logFor(fresh.invoiceId)).length).toBe(1);

    // Un paiement en cours de vérification suspend les relances.
    const paying = await seedOrder("Client Paiement en cours", 20);
    await db.rpc("declare_payment", {
      p_invoice_id: paying.invoiceId, p_provider: "manual_mobile_money", p_ref: `E2E-RM-${suffix()}`, p_operator: "airtel_money",
      p_amount_cents: 25_000_000, p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
    });
    await request.get(path, auth);
    expect(await logFor(paying.invoiceId)).toEqual([]);
  });

  test("accès : l'espace client, les fichiers, l'administration et les exports exigent une connexion", async ({ request }) => {
    // Espace client : redirigé vers la connexion, aucune donnée.
    for (const p of ["/fr/espace", `/fr/espace/factures/${NULL_UUID}`]) {
      const r = await request.get(p, { maxRedirects: 0 });
      expect([302, 303, 307, 308], p).toContain(r.status());
      expect(r.headers()["location"], p).toContain("/fr/espace/connexion");
    }
    expect((await request.get(`/api/espace/files/${NULL_UUID}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/espace/files/pas-un-uuid`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/espace/documents/facture/${NULL_UUID}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/espace/documents/devis/${NULL_UUID}`, { maxRedirects: 0 })).status()).toBe(404);

    // Pages privées : pas de cache, pas d'indexation, et robots.txt les écarte.
    const login = await request.get("/fr/espace/connexion");
    expect(login.headers()["cache-control"]).toContain("no-store");
    expect(login.headers()["x-robots-tag"]).toContain("noindex");
    expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /*/espace");

    // Administration : pages redirigées, fichiers et exports refusés.
    for (const p of ["/admin/paiements", "/admin/projets", `/admin/projets/${NULL_UUID}`, "/admin/clients", `/admin/clients/${NULL_UUID}`]) {
      const r = await request.get(p, { maxRedirects: 0 });
      expect([302, 303, 307, 308], p).toContain(r.status());
      expect(r.headers()["location"], p).toContain("/admin/login");
    }
    for (const p of ["/admin/exports/paiements", "/admin/exports/factures", `/admin/paiements/preuve/${NULL_UUID}`, `/admin/projets/fichier/${NULL_UUID}`]) {
      expect([401, 404], p).toContain((await request.get(p, { maxRedirects: 0 })).status());
    }
  });

  test("connexion sans mot de passe : réponse neutre, aucun compte créé pour une adresse inconnue, lien invalide refusé", async ({ page }) => {
    const stranger = `e2e-inconnu-${Date.now()}@example.test`;
    await page.goto("/fr/espace/connexion");
    await page.locator("#email").fill(stranger);
    await page.getByRole("button", { name: "Recevoir mon lien de connexion" }).click();
    // Même réponse pour toute adresse : on ne révèle pas qui est client.
    await expect(page.locator("main")).toContainText("Si cette adresse correspond à un dossier AFLEC");
    await page.waitForTimeout(2500); // l'envoi se fait après la réponse
    const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
    expect(users.users.some((u) => u.email === stranger)).toBe(false);
    expect((await db.from("notification_log").select("id", { count: "exact", head: true }).eq("to_email", stranger)).count).toBe(0);

    // Lien mal formé ou périmé.
    await page.goto("/fr/espace/callback?token_hash=abc");
    await expect(page.locator("main")).toContainText("Ce lien a expiré");
    await page.goto(`/fr/espace/callback?token_hash=${randomBytes(24).toString("base64url")}`);
    await expect(page.getByRole("button", { name: "Ouvrir mon espace" })).toBeVisible(); // ouvrir le lien ne consomme rien
    await page.getByRole("button", { name: "Ouvrir mon espace" }).click();
    await expect(page.locator("main")).toContainText("Ce lien a expiré");
    await page.goto("/fr/espace");
    await expect(page).toHaveURL(/\/fr\/espace\/connexion$/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Avec connexion : crée de VRAIS comptes de connexion factices (@example.test) chez Supabase Auth, supprimés
// ensuite. Ignoré sans E2E_AUTH=1, donc jamais lancé sans accord explicite du propriétaire.
// ---------------------------------------------------------------------------------------------------------
test.describe("espace client et administration avec connexion (comptes de test)", () => {
  test.skip(!url || !serviceKey || !process.env.E2E_AUTH, "E2E_AUTH=1 requis : crée des comptes de connexion factices");

  let db: SupabaseClient;
  const userIds: string[] = [];
  const uploaded: string[] = []; // livrables de test : retirés du stockage même si le test échoue en route
  const original = new Map<string, unknown>();

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("key,value").in("key", [...SETTING_KEYS]);
    for (const row of data ?? []) original.set(row.key, row.value);
    await db.from("site_settings").upsert([
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000 00 000 00", holder: "Bénéficiaire E2E" }] },
      { key: "payment_providers", value: { manual_mobile_money: true } },
    ]);
  });

  test.afterAll(async () => {
    for (const key of SETTING_KEYS) {
      if (original.has(key)) await db.from("site_settings").upsert({ key, value: original.get(key) });
      else await db.from("site_settings").delete().eq("key", key);
    }
    if (uploaded.length) await db.storage.from("deliverables").remove(uploaded);
    for (const id of userIds) await db.auth.admin.deleteUser(id);
  });

  /** Lien de connexion à usage unique, généré côté serveur : aucun e-mail n'est envoyé. */
  async function loginHash(email: string) {
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
    expect(error).toBeNull();
    userIds.push(data.user!.id);
    return { hash: data.properties!.hashed_token, type: data.properties!.verification_type, userId: data.user!.id };
  }

  async function seed(name: string) {
    const email = `e2e-auth-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    const { data, error } = await db.rpc("create_order", {
      p_client: { name, email, phone: "", country: "", organisation: "" },
      p_items: [{ code: "diagnostic", qty: 1 }],
      p_brief: { goal: "x".repeat(25), dataDescription: "y".repeat(15), sector: "autre", organisation: "", dataLink: "" },
      p_locale: "fr",
      p_idempotency_key: randomBytes(18).toString("base64url"),
      p_token_hash: sha256(newToken()),
      p_terms_version: "e2e",
      p_body: { reference: "__ORDER_NUMBER__", clauses: [] },
      p_signer_name: name,
      p_ip_hash: sha256("e2e"),
      p_deposit_percent: 50,
      p_expected_total_cents: 50_000_000,
    });
    expect(error).toBeNull();
    const r = data as { contract_id: string; invoice_id: string };
    const { data: inv } = await db.from("invoices").select("number").eq("id", r.invoice_id).single();
    return { email, name, contractId: r.contract_id, invoiceId: r.invoice_id, invoiceNumber: inv!.number as string };
  }

  test("de la facture à la validation du lot : paiement, validation admin, projet, livraison, validation client, isolation", async ({ browser, page }) => {
    test.setTimeout(300_000); // nombreuses pages compilées à froid par le serveur de développement
    const a = await seed("Aina Alpha");
    const b = await seed("Bako Beta");
    const adminEmail = `e2e-admin-${Date.now()}@example.test`;
    const admin = await loginHash(adminEmail);
    await db.from("admins").insert({ user_id: admin.userId });

    // Le client A déclare son paiement depuis son espace (connexion par lien à usage unique).
    const sessionA = await loginHash(a.email);
    const ctxA = await browser.newContext({ baseURL });
    const pageA = await ctxA.newPage();
    await pageA.goto(`/fr/espace/callback?token_hash=${sessionA.hash}&type=${sessionA.type}`);
    await pageA.getByRole("button", { name: "Ouvrir mon espace" }).click();
    await expect(pageA).toHaveURL(/\/fr\/espace$/);
    await expect(pageA.getByRole("heading", { level: 1 })).toContainText("Aina Alpha");
    await expect(pageA.locator("main")).toContainText(a.invoiceNumber);
    await expect(pageA.locator("main")).not.toContainText(b.invoiceNumber); // isolation entre clients
    await expect(pageA.locator("main")).toContainText("le délai de livraison démarre à la réception de l'acompte");
    // La fiche client est rattachée au compte à la première connexion.
    const { data: linked } = await db.from("clients").select("owner_user_id").eq("email", a.email).single();
    expect(linked!.owner_user_id).toBe(sessionA.userId);

    // Le client B ne voit ni la facture ni le projet de A, ni par adresse directe.
    const sessionB = await loginHash(b.email);
    const ctxB = await browser.newContext({ baseURL });
    const pageB = await ctxB.newPage();
    await pageB.goto(`/fr/espace/callback?token_hash=${sessionB.hash}&type=${sessionB.type}`);
    await pageB.getByRole("button", { name: "Ouvrir mon espace" }).click();
    await expect(pageB.locator("main")).toContainText(b.invoiceNumber);
    await expect(pageB.locator("main")).not.toContainText(a.invoiceNumber);
    expect((await pageB.request.get(`/fr/espace/factures/${a.invoiceId}`, { maxRedirects: 0 })).status()).toBe(404);

    // A déclare son paiement.
    const ref = `E2E-AUTH-${suffix()}`;
    await pageA.goto(`/fr/espace/factures/${a.invoiceId}`);
    await pageA.waitForTimeout(3600);
    await pageA.getByLabel("Opérateur").selectOption("mvola");
    await pageA.getByLabel("Référence de la transaction").fill(ref);
    await pageA.getByRole("button", { name: "Déclarer mon paiement" }).click();
    await expect(pageA.locator("main")).toContainText("Votre paiement est en cours de vérification");

    // L'administrateur valide dans /admin/paiements (case obligatoire, puis bouton).
    await page.goto(`/admin/callback?token_hash=${admin.hash}&type=${admin.type}`);
    await page.goto("/admin/paiements");
    const card = page.locator("li", { hasText: ref });
    await expect(card).toContainText(a.invoiceNumber);
    await card.getByRole("button", { name: "Valider le paiement" }).click();
    await expect(page.locator("main")).toContainText("cochez la case", { ignoreCase: true }); // refus sans vérification
    await page.locator("li", { hasText: ref }).getByRole("checkbox").check();
    await page.locator("li", { hasText: ref }).getByRole("button", { name: "Valider le paiement" }).click();
    await expect(page.locator("main")).toContainText("Paiement validé");

    // Projet en cours, échéance visible côté client avec compte à rebours calculé par le serveur.
    await pageA.goto("/fr/espace");
    await expect(pageA.locator("main")).toContainText(/jours? restants?/);
    await expect(pageA.locator("main")).toContainText("En cours");
    const { data: project } = await db.from("projects").select("id").eq("contract_id", a.contractId).single();
    const { data: lot } = await db.from("deliverable_lots").select("id,contract_lot_id").eq("project_id", project!.id).single();

    // Livraison : fichier déposé dans le bucket privé, puis lot livré.
    const path = `${project!.id}/${lot!.id}/rapport-e2e.pdf`;
    uploaded.push(path);
    const up = await db.storage.from("deliverables").upload(path, Buffer.from("%PDF-1.4 e2e"), { contentType: "application/pdf" });
    expect(up.error).toBeNull();
    const { data: fileRow } = await db.from("deliverable_files").insert({ lot_id: lot!.id, storage_path: path, name: "rapport-e2e.pdf", size: 12 }).select("id").single();
    // Non livré : le fichier est invisible pour le client (même par adresse directe).
    expect((await pageA.request.get(`/api/espace/files/${fileRow!.id}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await db.rpc("mark_lot_delivered", { p_lot_id: lot!.contract_lot_id, p_actor: "e2e-admin" })).error).toBeNull();

    await pageA.goto("/fr/espace");
    await expect(pageA.locator("main")).toContainText("Livré");
    const download = await pageA.request.get(`/api/espace/files/${fileRow!.id}`, { maxRedirects: 0 });
    expect(download.status()).toBe(302);
    expect(download.headers()["location"]).toMatch(/^https:\/\//);
    expect((await pageB.request.get(`/api/espace/files/${fileRow!.id}`, { maxRedirects: 0 })).status()).toBe(404); // autre client

    // Correction demandée, nouvelle remise, puis validation.
    await pageA.locator("summary", { hasText: "Demander une correction" }).click();
    await pageA.getByLabel("Que faut-il corriger ?").fill("Merci de corriger le tableau 2.");
    await pageA.getByRole("button", { name: "Envoyer la demande" }).click();
    await expect(pageA.locator("main")).toContainText("Votre demande de correction est envoyée");
    expect((await db.from("deliverable_lots").select("status").eq("id", lot!.id).single()).data!.status).toBe("a_corriger");
    expect((await db.rpc("redeliver_lot", { p_lot_id: lot!.id, p_actor: "e2e-admin" })).error).toBeNull();
    await pageA.goto("/fr/espace");
    await pageA.getByRole("button", { name: "Valider ce lot" }).click();
    await expect(pageA.locator("main")).toContainText("Lot validé");
    expect((await db.from("projects").select("status").eq("id", project!.id).single()).data!.status).toBe("termine");

    // Messagerie du projet.
    await pageA.getByLabel("Votre message").fill("Merci pour la livraison.");
    await pageA.getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(pageA.locator("main")).toContainText("Message envoyé");
    await pageB.reload();
    await expect(pageB.locator("main")).not.toContainText("Merci pour la livraison");

    await db.storage.from("deliverables").remove([path]);
    await ctxA.close();
    await ctxB.close();
  });
});
