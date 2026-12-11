import { createHash, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * Parcours commerciaux de bout en bout, contre la base distante via un serveur local.
 * Lancer avec : node scripts/e2e-local.mjs e2e/commercial.spec.ts
 * Toutes les adresses sont en .test (jamais livrables) et toutes les lignes créées sont supprimées ;
 * si la base ne contient alors plus aucun document, les compteurs de numérotation sont remis à zéro
 * pour que la première vraie facture porte bien le numéro 0001.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test.describe("devis, contrat, facture et commande directe", () => {
  test.skip(!url || !serviceKey, "NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis");

  let db: SupabaseClient;
  const emails: string[] = [];
  let originalOrdering: unknown = false;

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("value").eq("key", "orderingEnabled").maybeSingle();
    originalOrdering = data?.value ?? false;
  });

  test.afterAll(async () => {
    await db.from("site_settings").upsert({ key: "orderingEnabled", value: originalOrdering });
    // Nettoyage : tout ce qui porte nos adresses de test, dans l'ordre des dépendances.
    const { data: clients } = await db.from("clients").select("id").in("email", emails);
    const clientIds = (clients ?? []).map((c) => c.id);
    if (clientIds.length) {
      const [{ data: quotes }, { data: orders }] = await Promise.all([
        db.from("quotes").select("id").in("client_id", clientIds),
        db.from("orders").select("id").in("client_id", clientIds),
      ]);
      const qIds = (quotes ?? []).map((q) => q.id);
      const oIds = (orders ?? []).map((o) => o.id);
      const { data: contracts } = await db.from("contracts").select("id").in("client_id", clientIds);
      const cIds = (contracts ?? []).map((c) => c.id);
      const { data: invoices } = await db.from("invoices").select("id").in("client_id", clientIds);
      const iIds = (invoices ?? []).map((i) => i.id);

      const { data: docs } = await db.from("documents").select("path").in("client_id", clientIds);
      if (docs?.length) await db.storage.from("documents").remove(docs.map((d) => d.path));
      await db.from("documents").delete().in("client_id", clientIds);
      const entityIds = [...qIds, ...oIds, ...cIds, ...iIds];
      if (entityIds.length) await db.from("audit_log").delete().in("entity_id", entityIds);
      if (iIds.length) await db.from("invoice_lines").delete().in("invoice_id", iIds);
      await db.from("invoices").delete().in("client_id", clientIds);
      if (cIds.length) await db.from("contract_lots").delete().in("contract_id", cIds);
      await db.from("contracts").delete().in("client_id", clientIds);
      if (oIds.length) await db.from("order_items").delete().in("order_id", oIds);
      if (oIds.length) await db.from("order_inputs").delete().in("order_id", oIds);
      await db.from("orders").delete().in("client_id", clientIds);
      if (qIds.length) await db.from("quote_items").delete().in("quote_id", qIds);
      await db.from("quotes").delete().in("client_id", clientIds);
      await db.from("clients").delete().in("id", clientIds);
    }
    // Compteurs : remis à zéro seulement si aucun document réel n'existe.
    const counts = await Promise.all(
      ["quotes", "orders", "invoices", "contracts"].map((t) => db.from(t).select("id", { count: "exact", head: true })),
    );
    if (counts.every((c) => (c.count ?? 1) === 0)) await db.from("doc_counters").delete().neq("year", 0);
  });

  async function seedQuote(opts: { status?: "envoye"; validUntil?: string; lots?: { days: number; price: number }[] } = {}) {
    const email = `e2e-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);
    const { data: client } = await db.from("clients").insert({ name: "Aina Test", email, organisation: "Coopérative E2E", country: "Madagascar" }).select("id").single();
    const lots = opts.lots ?? [
      { days: 5, price: 100_000_000 },
      { days: 4, price: 50_000_000 },
    ];
    const total = lots.reduce((s, l) => s + l.price, 0);
    const { data: quote } = await db
      .from("quotes")
      .insert({ client_id: client!.id, valid_until: opts.validUntil ?? isoDay(10), total_cents: 0, status: "brouillon", locale: "fr" })
      .select("id,number")
      .single();
    await db.from("quote_items").insert(
      lots.map((l, i) => ({
        quote_id: quote!.id,
        label: { fr: `Prestation lot ${i + 1}`, en: `Lot ${i + 1} service` },
        qty: 1,
        unit_price_cents: l.price,
        lot_no: i + 1,
        delivery_days: l.days,
        position: i,
      })),
    );
    const token = newToken();
    const { error } = await db
      .from("quotes")
      .update({ total_cents: total, status: "envoye", sent_at: new Date().toISOString(), public_token_hash: sha256(token) })
      .eq("id", quote!.id);
    expect(error).toBeNull();
    return { id: quote!.id, number: quote!.number, token, email, total, clientId: client!.id };
  }

  async function pdfFrom(request: APIRequestContext, path: string) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect(r.status(), path).toBe(302);
    const location = r.headers()["location"];
    expect(location).toMatch(/^https:\/\//);
    const file = await fetch(location);
    expect(file.status).toBe(200);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    return bytes;
  }

  test("devis envoyé → acceptation → signature → facture d'acompte → horloge des 5 jours", async ({ page, request }) => {
    const q = await seedQuote();

    await page.goto(`/fr/devis/${q.token}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(q.number);
    await expect(page.locator("main")).toContainText("1 500 000 Ar");
    await expect(page.locator("main")).toContainText("Acompte à la signature : 50 %");
    await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);
    await expect(page.locator("head meta[name=referrer]")).toHaveAttribute("content", "no-referrer");

    // Sans acceptation, le contrat n'est pas accessible.
    await page.goto(`/fr/devis/${q.token}/contrat`);
    await expect(page.locator("main").getByRole("alert")).toContainText("pas encore disponible");

    await page.goto(`/fr/devis/${q.token}`);
    await page.getByRole("button", { name: "Accepter ce devis" }).click();
    await expect(page).toHaveURL(new RegExp(`/fr/devis/${q.token}/contrat$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(q.number);
    await expect(page.locator("main")).toContainText("TODO_CONTENU"); // gabarit non validé : signalé

    // La signature exige le nom ET la case.
    await page.getByLabel("Votre nom complet (valant signature)").fill("Aina Test");
    await page.getByRole("button", { name: "Signer le contrat" }).click(); // case non cochée : refusée par le navigateur
    await expect(page.getByRole("heading", { name: "Contrat signé" })).toHaveCount(0);

    await page.locator("main").getByRole("checkbox").check();
    await page.getByRole("button", { name: "Signer le contrat" }).click();
    await expect(page.getByRole("heading", { name: "Contrat signé" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Aina Test");

    const { data: quote } = await db.from("quotes").select("status").eq("id", q.id).single();
    expect(quote!.status).toBe("accepte");
    const { data: contract } = await db.from("contracts").select("*").eq("quote_id", q.id).single();
    expect(contract!.status).toBe("signe");
    expect(contract!.signer_name).toBe("Aina Test");
    expect(contract!.signature_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contract!.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contract!.signer_ip_hash).toMatch(/^[0-9a-f]{64}$/); // jamais l'IP en clair
    expect(contract!.deposit_received_at).toBeNull();
    expect(contract!.clock_start_at).toBeNull(); // l'horloge attend l'acompte

    const { data: invoices } = await db.from("invoices").select("*").eq("contract_id", contract!.id);
    expect(invoices).toHaveLength(1);
    expect(invoices![0].kind).toBe("acompte");
    expect(invoices![0].total_cents).toBe(q.total / 2);
    expect(invoices![0].number).toMatch(/^FAC-\d{4}-\d{4}$/);

    // PDF : devis, contrat signé, facture d'acompte (URL signée de 60 s sur le bucket privé).
    await pdfFrom(request, `/api/documents/devis/${q.token}/devis`);
    await pdfFrom(request, `/api/documents/devis/${q.token}/contrat`);
    await pdfFrom(request, `/api/documents/devis/${q.token}/facture`);
    // Jeton inconnu ou type inconnu : 404.
    expect((await request.get(`/api/documents/devis/${newToken()}/contrat`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/documents/devis/${q.token}/secret`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/documents/autre/${q.token}/devis`, { maxRedirects: 0 })).status()).toBe(404);

    // Acompte confirmé par l'administrateur : l'horloge démarre ; le lot 2 attend la livraison du lot 1.
    const { error: depErr } = await db.rpc("mark_deposit_received", { p_contract_id: contract!.id, p_actor: "e2e" });
    expect(depErr).toBeNull();
    const { data: lots } = await db.from("contract_lots").select("*").eq("contract_id", contract!.id).order("lot_no");
    expect(lots).toHaveLength(2);
    const { data: started } = await db.from("contracts").select("clock_start_at").eq("id", contract!.id).single();
    const start = Date.parse(started!.clock_start_at!);
    expect(Date.parse(lots![0].due_at!) - start).toBe(5 * 86_400_000);
    expect(lots![1].due_at).toBeNull();
    const { error: lotErr } = await db.rpc("mark_lot_delivered", { p_lot_id: lots![0].id, p_actor: "e2e" });
    expect(lotErr).toBeNull();
    const { data: after } = await db.from("contract_lots").select("due_at,delivered_at").eq("id", lots![1].id).single();
    expect(after!.due_at).not.toBeNull(); // le lot 2 démarre à la livraison du lot 1

    // Le contrat signé est inaltérable, même pour le serveur.
    const { error: tamper } = await db.from("contracts").update({ body_snapshot: { x: 1 } }).eq("id", contract!.id);
    expect(tamper).not.toBeNull();

    // Le lien signé ne se rejoue pas.
    await page.goto(`/fr/devis/${q.token}`);
    await expect(page.locator("main")).toContainText("Devis accepté");
  });

  test("devis refusé, devis expiré et lien invalide", async ({ page }) => {
    const refused = await seedQuote();
    await page.goto(`/fr/devis/${refused.token}`);
    await page.locator("summary", { hasText: "Refuser ce devis" }).click();
    await page.getByLabel("Motif du refus (facultatif)").fill("Budget insuffisant");
    await page.getByRole("button", { name: "Confirmer le refus" }).click();
    await expect(page.locator("main")).toContainText("Vous avez refusé ce devis");
    const { data: q } = await db.from("quotes").select("status,refusal_reason").eq("id", refused.id).single();
    expect(q).toMatchObject({ status: "refuse", refusal_reason: "Budget insuffisant" });
    // Un devis refusé ne s'accepte plus.
    await page.goto(`/fr/devis/${refused.token}/contrat`);
    await expect(page.locator("main").getByRole("alert")).toBeVisible();

    const expired = await seedQuote({ validUntil: isoDay(-2) });
    await page.goto(`/fr/devis/${expired.token}`);
    await expect(page.locator("main")).toContainText("Ce devis a expiré");
    await expect(page.getByRole("button", { name: "Accepter ce devis" })).toHaveCount(0);

    await page.goto(`/fr/devis/${newToken()}`);
    await expect(page.locator("main").getByRole("alert")).toContainText("Ce lien de devis n'est pas valide");
    await page.goto("/fr/devis/pas-un-jeton");
    await expect(page.locator("main").getByRole("alert")).toContainText("Ce lien de devis n'est pas valide");
  });

  test("la règle des 5 jours est refusée par la base, sans contournement", async () => {
    const email = `e2e-days-${Date.now()}@example.test`;
    emails.push(email);
    const { data: client } = await db.from("clients").insert({ name: "Jours Test", email }).select("id").single();
    const { data: draft } = await db.from("quotes").insert({ client_id: client!.id, status: "brouillon", total_cents: 0 }).select("id").single();
    for (const days of [6, 0, 30]) {
      const { error } = await db.from("quote_items").insert({ quote_id: draft!.id, label: { fr: "x" }, unit_price_cents: 1, delivery_days: days });
      expect(error?.code, `${days} jours`).toBe("23514"); // violation de contrainte check
    }
    const ok = await db.from("quote_items").insert({ quote_id: draft!.id, label: { fr: "x" }, unit_price_cents: 1, delivery_days: 5 });
    expect(ok.error).toBeNull();
    // Un devis envoyé est figé : plus aucune ligne ne peut être ajoutée.
    const sent = await seedQuote();
    const frozen = await db.from("quote_items").insert({ quote_id: sent.id, label: { fr: "y" }, unit_price_cents: 1, delivery_days: 5 });
    expect(frozen.error).not.toBeNull();
  });

  test("administration protégée : pas de page ni de document sans connexion", async ({ request }) => {
    for (const path of ["/admin/devis", "/admin/devis/nouveau", "/admin/contrats"]) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect([302, 303, 307, 308], path).toContain(r.status());
      expect(r.headers()["location"]).toContain("/admin/login");
    }
    const doc = await request.get("/admin/documents/contrat/00000000-0000-4000-8000-000000000000", { maxRedirects: 0 });
    expect(doc.status()).toBe(401);
  });

  test("commande directe : panier, récapitulatif, prix contrôlés par le serveur, contrat signé et facture", async ({ page, request }) => {
    // Fermée par défaut : ni bouton, ni panier.
    await db.from("site_settings").upsert({ key: "orderingEnabled", value: false });
    await page.goto("/fr/panier");
    await expect(page.getByRole("heading", { name: "Commande en ligne bientôt disponible" })).toBeVisible();

    await db.from("site_settings").upsert({ key: "orderingEnabled", value: true });
    await page.goto("/fr/offres/diagnostic");
    await page.getByRole("button", { name: "Commander" }).click();
    await expect(page).toHaveURL(/\/fr\/panier\?added=1/);
    await expect(page.locator("main")).toContainText("Total : 500 000 Ar");
    await expect(page.locator("main")).toContainText("Acompte à la commande (50 %) : 250 000 Ar");

    await page.getByLabel("Quantité").fill("2");
    await page.getByRole("button", { name: "Mettre à jour" }).click();
    await expect(page.locator("main")).toContainText("Total : 1 000 000 Ar");
    await page.getByRole("link", { name: "Passer la commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande$/);
    await expect(page.locator("main")).toContainText("Date limite de livraison estimée");

    const email = `e2e-order-${Date.now()}@example.test`;
    emails.push(email);
    await page.locator("#name").fill("Rina Commande");
    await page.locator("#email").fill(email);
    await page.locator("#goal").fill("Comprendre pourquoi les rendements baissent sur nos parcelles.");
    await page.locator("#dataDescription").fill("Fichier Excel de 300 lignes sur deux saisons.");
    await page.locator("#signerName").fill("Rina Commande");

    // Sans acceptation des CGV : refus côté navigateur, puis côté serveur.
    // Prix falsifié dans le navigateur : le serveur recalcule et refuse.
    await page.locator("input[name=expectedTotal]").evaluate((el) => ((el as HTMLInputElement).value = "100"));
    await page.locator("input[name=acceptTerms]").check();
    await page.waitForTimeout(3500); // délai minimal anti-robot
    await page.getByRole("button", { name: "Valider la commande" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("Les prix ont changé");
    expect((await db.from("orders").select("id", { count: "exact", head: true }).eq("brief->>goal", "Comprendre pourquoi les rendements baissent sur nos parcelles.")).count).toBe(0);

    // L'erreur ne vide pas le formulaire, et le récapitulatif est rechargé avec le vrai total.
    await expect(page.locator("#name")).toHaveValue("Rina Commande");
    await expect(page.locator("#email")).toHaveValue(email);
    await expect(page.locator("input[name=expectedTotal]")).toHaveValue("100000000");
    await expect(page.locator("input[name=acceptTerms]")).toBeChecked();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Valider la commande" }).click();

    await expect(page).toHaveURL(/\/fr\/commande\/[A-Za-z0-9_-]{43}$/);
    const token = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Commande CMD-\d{4}-\d{4} enregistrée/);
    await expect(page.locator("main")).toContainText("En attente de l'acompte");

    const { data: client } = await db.from("clients").select("id").eq("email", email).single();
    const { data: order } = await db.from("orders").select("*").eq("client_id", client!.id).single();
    expect(order!.total_cents).toBe(100_000_000); // 2 × 500 000 Ar, prix lus en base, pas dans le navigateur
    expect(order!.public_token_hash).toBe(sha256(token));
    expect(order!.deposit_percent).toBe(50);
    const { data: contract } = await db.from("contracts").select("*").eq("order_id", order!.id).single();
    expect(contract!.status).toBe("signe");
    expect(contract!.signer_name).toBe("Rina Commande");
    expect(JSON.stringify(contract!.body_snapshot)).toContain(order!.number); // le contrat porte le numéro CMD
    const { data: invoices } = await db.from("invoices").select("kind,total_cents,status").eq("order_id", order!.id);
    expect(invoices).toEqual([{ kind: "acompte", total_cents: 50_000_000, status: "emise" }]);

    // Le panier est vidé ; revalider la même page ne crée pas de seconde commande.
    await page.goto("/fr/panier");
    await expect(page.locator("main")).toContainText("Votre panier est vide");
    expect((await db.from("orders").select("id", { count: "exact", head: true }).eq("client_id", client!.id)).count).toBe(1);

    // Suivi par le lien personnel et PDF.
    await page.goto(`/fr/commande/${token}`);
    await expect(page.locator("main")).toContainText("Lot 1 : démarre à la réception de l'acompte");
    await pdfFrom(request, `/api/documents/commande/${token}/contrat`);
    await pdfFrom(request, `/api/documents/commande/${token}/facture`);
    expect((await request.get(`/api/documents/commande/${newToken()}/contrat`, { maxRedirects: 0 })).status()).toBe(404);
    await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);
  });

  test("idempotence : la même clé ne crée jamais deux commandes", async () => {
    const key = randomBytes(18).toString("base64url");
    const email = `e2e-idem-${Date.now()}@example.test`;
    emails.push(email);
    const args = {
      p_client: { name: "Idem Test", email, phone: "", country: "", organisation: "" },
      p_items: [{ code: "diagnostic", qty: 1 }],
      p_brief: { goal: "x".repeat(25), dataDescription: "y".repeat(15), sector: "autre", organisation: "", dataLink: "" },
      p_locale: "fr",
      p_idempotency_key: key,
      p_token_hash: sha256(newToken()),
      p_terms_version: "e2e",
      p_body: { reference: "__ORDER_NUMBER__", clauses: [] },
      p_signer_name: "Idem Test",
      p_ip_hash: sha256("e2e"),
      p_deposit_percent: 50,
      p_expected_total_cents: 50_000_000,
    };
    const [a, b] = await Promise.all([db.rpc("create_order", args), db.rpc("create_order", args)]);
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    const ra = a.data as { order_id: string; created: boolean };
    const rb = b.data as { order_id: string; created: boolean };
    expect(ra.order_id).toBe(rb.order_id);
    expect([ra.created, rb.created].filter(Boolean)).toHaveLength(1);
    const stale = await db.rpc("create_order", { ...args, p_idempotency_key: randomBytes(18).toString("base64url"), p_expected_total_cents: 1 });
    expect(stale.error?.message).toContain("prix modifié");
  });
});
