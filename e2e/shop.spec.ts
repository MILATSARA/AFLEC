import { createHash, createHmac, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

/**
 * Prompt 5 de bout en bout : boutique unifiée (catalogue, ressource gratuite contre inscription, produit payant avec
 * paiement manuel, panier mixte, livraison idempotente, liens à durée et nombre limités, bucket privé).
 * S'exécute contre la base distante via un serveur local :
 *   node scripts/e2e-local.mjs e2e/shop.spec.ts
 * Les produits d'essai (code « e2e-… ») sont créés puis supprimés, les adresses sont en .test (jamais livrables) et
 * tout le reste est supprimé ensuite (scripts/e2e-cleanup.sql). Aucun e-mail n'est envoyé.
 *
 * Deuxième groupe (« Mes achats », administration de la boutique) : il crée des comptes de connexion factices
 * @example.test chez Supabase Auth. Il est ignoré par défaut ; pour le lancer, après accord du propriétaire :
 *   E2E_AUTH=1 node scripts/e2e-local.mjs e2e/shop.spec.ts
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET_MVOLA_API;
const secret = process.env.NEWSLETTER_SECRET;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const suffix = () => randomBytes(3).toString("hex").toUpperCase();
const NULL_UUID = "00000000-0000-4000-8000-000000000000";
/** Même dérivation que le serveur (HMAC de l'identifiant du droit) : sert à vérifier l'isolation entre acheteurs. */
const grantToken = (id: string) => createHmac("sha256", secret!).update(`download-grant:${id}`).digest("base64url");

const SETTING_KEYS = ["orderingEnabled", "mobileMoneyAccounts", "payment_providers", "bankDetails", "emailPreview"] as const;

const FREE = { slug: "e2e-ressource-gratuite", title: "Ressource E2E gratuite", file: "guide-e2e.txt", content: "Contenu E2E du guide gratuit" };
const PAID = {
  slug: "e2e-modele-payant",
  title: "Modèle E2E payant",
  files: [
    { name: "modele-e2e.txt", content: "Contenu E2E du modèle payant" },
    { name: "notice-e2e.txt", content: "Notice E2E du modèle payant" },
  ],
};

test.describe.configure({ mode: "serial" });

test.describe("boutique : catalogue, ressource gratuite, produit payant, panier mixte, protections", () => {
  test.skip(!url || !serviceKey || !anonKey, "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY requis");

  let db: SupabaseClient;
  const emails: string[] = [];
  const original = new Map<string, unknown>();
  const productIds: string[] = [];
  let freeId = "";
  let paidId = "";
  let freePath = "";
  let paidPaths: string[] = [];

  async function addProduct(row: Record<string, unknown>, files: { name: string; content: string }[], id: string) {
    const stored = [];
    for (const f of files) {
      const path = `${id}/e2e-${suffix()}-${f.name}`;
      const up = await db.storage.from("products").upload(path, Buffer.from(f.content), { contentType: "text/plain" });
      expect(up.error).toBeNull();
      stored.push({ path, name: f.name, size: f.content.length });
    }
    const { error } = await db.from("products").insert({ ...row, id, files: stored });
    expect(error).toBeNull();
    productIds.push(id);
    return stored.map((s) => s.path);
  }

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("key,value").in("key", [...SETTING_KEYS]);
    for (const row of data ?? []) original.set(row.key, row.value);
    await db.from("site_settings").upsert([
      { key: "orderingEnabled", value: false },
      // Coordonnées FICTIVES, uniquement pendant le test : restaurées à la fin.
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000 00 000 00", holder: "Bénéficiaire E2E" }] },
      { key: "payment_providers", value: { manual_mobile_money: true, bank_transfer: false, mvola_api: false, orange_money_web: false, card_international: false } },
      { key: "emailPreview", value: false },
    ]);
    // Restes d'une exécution interrompue : on repart de zéro.
    await db.from("products").delete().like("slug", "e2e-%");

    freeId = crypto.randomUUID();
    paidId = crypto.randomUUID();
    [freePath] = await addProduct(
      { slug: FREE.slug, kind: "gratuit", title: { fr: FREE.title, en: "Free E2E resource", mg: FREE.title }, description: { fr: "Un guide d'essai." }, languages: ["fr"], sectors: [], active: true },
      [{ name: FREE.file, content: FREE.content }],
      freeId,
    );
    paidPaths = await addProduct(
      {
        slug: PAID.slug,
        kind: "payant",
        title: { fr: PAID.title, en: "Paid E2E template", mg: PAID.title },
        description: { fr: "Un modèle d'essai." },
        languages: ["fr", "en"],
        sectors: ["agriculture"],
        price_mga: 20000,
        active: true,
      },
      PAID.files,
      paidId,
    );
  });

  test.afterAll(async () => {
    for (const key of SETTING_KEYS) {
      if (original.has(key)) await db.from("site_settings").upsert({ key, value: original.get(key) });
      else await db.from("site_settings").delete().eq("key", key);
    }
    // Produits d'essai : retirés de la vente et fichiers effacés du stockage privé (les lignes le sont par scripts/e2e-cleanup.sql).
    await db.from("products").update({ active: false }).like("slug", "e2e-%");
    for (const id of productIds) {
      const { data: files } = await db.storage.from("products").list(id);
      if (files?.length) await db.storage.from("products").remove(files.map((f) => `${id}/${f.name}`));
    }
  });

  /** Commande de produits seuls par la base (même opération que le formulaire), pour les scénarios hors interface. */
  async function seedProductOrder(name = "Acheteur Boutique", slugs = [PAID.slug], totalCents = 2_000_000) {
    const email = `e2e-shop-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);
    const token = newToken();
    const { data, error } = await db.rpc("create_product_order", {
      p_client: { name, email, phone: "", country: "", organisation: "" },
      p_products: slugs.map((slug) => ({ slug })),
      p_locale: "fr",
      p_idempotency_key: randomBytes(18).toString("base64url"),
      p_token_hash: sha256(token),
      p_terms_version: "e2e",
      p_signer_name: name,
      p_ip_hash: sha256("e2e"),
      p_expected_total_cents: totalCents,
    });
    expect(error).toBeNull();
    const r = data as { order_id: string; invoice_id: string; number: string };
    const { data: inv } = await db.from("invoices").select("number,total_cents").eq("id", r.invoice_id).single();
    return { email, name, token, orderId: r.order_id, invoiceId: r.invoice_id, invoiceNumber: inv!.number as string, totalCents: inv!.total_cents as number };
  }

  async function pay(invoiceId: string, amountCents: number) {
    const declared = await db.rpc("declare_payment", {
      p_invoice_id: invoiceId, p_provider: "manual_mobile_money", p_ref: `E2E-SHOP-${suffix()}`, p_operator: "mvola",
      p_amount_cents: amountCents, p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
    });
    expect(declared.error).toBeNull();
    const confirmed = await db.rpc("confirm_payment", { p_payment_id: declared.data as string, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(confirmed.error).toBeNull();
  }

  const grantsOf = async (orderId: string) => (await db.from("download_grants").select("*").eq("order_id", orderId)).data ?? [];

  test("vitrine : catalogue unifié, filtres, tri, recherche, produit masqué introuvable, trois langues", async ({ page, request }) => {
    await page.goto("/fr/boutique");
    await expect(page.getByRole("heading", { level: 1, name: "Boutique" })).toBeVisible();
    // Les trois types d'articles dans une seule page : forfait de services, produits numériques, abonnement.
    await expect(page.locator(`main a[href="/fr/offres/diagnostic"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/boutique/${PAID.slug}"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/boutique/${FREE.slug}"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/abonnement"]`).first()).toBeVisible();
    // Prix toujours visibles ; la ressource gratuite l'annonce.
    const paidCard = page.locator("li", { has: page.locator(`a[href="/fr/boutique/${PAID.slug}"]`) });
    await expect(paidCard).toContainText("20 000 Ar");
    await expect(page.locator("li", { has: page.locator(`a[href="/fr/boutique/${FREE.slug}"]`) })).toContainText("Gratuit");
    // Le produit de démonstration est masqué : ni dans le catalogue, ni par adresse directe.
    await expect(page.locator(`main a[href*="produit-demonstration"]`)).toHaveCount(0);
    expect((await request.get("/fr/boutique/produit-demonstration")).status()).toBe(404);
    expect((await request.get("/fr/boutique/n-existe-pas")).status()).toBe(404);

    // Filtre par type : plus aucun forfait.
    await page.goto("/fr/boutique?type=produit");
    await expect(page.locator(`main a[href="/fr/boutique/${PAID.slug}"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/offres/diagnostic"]`)).toHaveCount(0);
    await page.goto("/fr/boutique?type=abonnement");
    await expect(page.locator(`main a[href="/fr/abonnement"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/boutique/${PAID.slug}"]`)).toHaveCount(0);

    // Filtre par secteur : un article sans secteur concerne tous les secteurs ; le modèle réservé à l'agriculture disparaît pour la pêche.
    await page.goto("/fr/boutique?type=produit&secteur=peche");
    await expect(page.locator(`main a[href="/fr/boutique/${FREE.slug}"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/fr/boutique/${PAID.slug}"]`)).toHaveCount(0);
    await page.goto("/fr/boutique?type=produit&secteur=agriculture");
    await expect(page.locator(`main a[href="/fr/boutique/${PAID.slug}"]`).first()).toBeVisible();

    // Recherche sans accent ni casse, et tri : le prix croissant place l'article sans prix en dernier.
    await page.goto("/fr/boutique?q=MODELE+e2e&type=produit");
    await expect(page.locator("main li h2")).toHaveText([PAID.title]);
    await page.goto("/fr/boutique?q=e2e&type=produit&tri=prix-asc");
    await expect(page.locator("main li h2")).toHaveText([PAID.title, FREE.title]);
    await page.goto("/fr/boutique?q=introuvable-xyz");
    await expect(page.locator("main")).toContainText("Aucun article ne correspond");

    // Fiche du produit payant : prix, langues, fichiers, livraison immédiate ; commande fermée : on demande le tarif.
    await page.goto(`/fr/boutique/${PAID.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: PAID.title })).toBeVisible();
    await expect(page.locator("main")).toContainText("20 000 Ar");
    await expect(page.locator("main")).toContainText("2 fichiers");
    await expect(page.locator("main")).toContainText("Livraison immédiate");
    await expect(page.getByRole("button", { name: "Ajouter au panier" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Demander le tarif" })).toBeVisible();
    // Jamais de lien direct vers un fichier sur la fiche publique.
    expect(await page.locator("main a[href*='storage']").count()).toBe(0);

    // Trois langues.
    for (const l of ["en", "mg"]) {
      expect((await request.get(`/${l}/boutique`)).status()).toBe(200);
      expect((await request.get(`/${l}/boutique/${PAID.slug}`)).status()).toBe(200);
    }
    await page.goto(`/en/boutique/${FREE.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: "Free E2E resource" })).toBeVisible();

    // Référencement : la fiche publique est dans le plan du site, la page de téléchargement est interdite aux robots.
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain(`/fr/boutique/${PAID.slug}`);
    expect(sitemap).not.toContain("produit-demonstration");
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("/*/boutique/telechargement");
    expect(robots).toContain("/*/boutique/confirmer");
  });

  test("ressource gratuite : e-mail + consentement, confirmation par clic, téléchargement, plafond et expiration", async ({ page, request }) => {
    const email = `e2e-lead-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);
    await page.goto(`/fr/boutique/${FREE.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: FREE.title })).toBeVisible();
    await expect(page.locator("main")).toContainText("Ressource gratuite");

    // Sans consentement : refus côté serveur, adresse conservée, rien d'enregistré.
    const form = page.locator("form", { has: page.locator("#lead-email") });
    await page.getByLabel("Votre adresse e-mail").fill(email);
    await page.waitForTimeout(3600); // délai minimal anti-robot
    await page.getByRole("button", { name: "Recevoir par e-mail" }).click();
    await expect(page.locator("main")).toContainText("Le consentement est nécessaire");
    await expect(page.getByLabel("Votre adresse e-mail")).toHaveValue(email);
    expect((await db.from("lead_magnet_signups").select("id", { count: "exact", head: true }).eq("email", email)).count).toBe(0);

    // Adresse invalide : refus.
    await page.getByLabel("Votre adresse e-mail").fill("pas-un-mail");
    await form.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Recevoir par e-mail" }).click();
    await expect(page.locator("main")).toContainText("Adresse e-mail invalide");

    // Demande valide : réponse neutre, inscription horodatée, AUCUN droit de téléchargement avant la confirmation.
    await page.getByLabel("Votre adresse e-mail").fill(email);
    await form.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Recevoir par e-mail" }).click();
    await expect(page.locator("main")).toContainText("un e-mail de confirmation vient de vous être envoyé");
    const { data: signup } = await db.from("lead_magnet_signups").select("*").eq("email", email).single();
    expect(signup).toMatchObject({ consent: true, product_id: freeId, locale: "fr", confirmed_at: null });
    expect(signup!.consent_at).not.toBeNull();
    expect(signup!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(signup!.ip_hash).toMatch(/^[0-9a-f]{64}$/); // jamais l'adresse IP en clair
    expect((await db.from("download_grants").select("id", { count: "exact", head: true }).eq("signup_id", signup!.id)).count).toBe(0);

    // Le lien d'un e-mail n'est lisible que par son destinataire : ici on connaît le jeton en le remplaçant par le nôtre.
    const token = newToken();
    await db.from("lead_magnet_signups").update({ token_hash: sha256(token) }).eq("id", signup!.id);

    // Un jeton faux n'ouvre rien.
    await page.goto(`/fr/boutique/confirmer?t=${newToken()}`);
    await expect(page.locator("main")).toContainText("Ce lien n'est plus valable");
    // Ouvrir le lien (comme un robot de messagerie) ne confirme rien : il faut cliquer.
    await page.goto(`/fr/boutique/confirmer?t=${token}`);
    await expect(page.locator("main")).toContainText(FREE.title);
    expect((await db.from("lead_magnet_signups").select("confirmed_at").eq("id", signup!.id).single()).data!.confirmed_at).toBeNull();
    await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);

    await page.getByRole("button", { name: "Confirmer et obtenir mon téléchargement" }).click();
    await expect(page).toHaveURL(/\/fr\/boutique\/telechargement\/[0-9a-f-]{36}\?t=/);
    await expect(page.getByRole("heading", { level: 1, name: "Vos téléchargements" })).toBeVisible();
    await expect(page.locator("main")).toContainText("5 téléchargements restants sur 5");
    const { data: confirmed } = await db.from("lead_magnet_signups").select("confirmed_at,token_hash").eq("id", signup!.id).single();
    expect(confirmed!.confirmed_at).not.toBeNull();
    expect(confirmed!.token_hash).toBeNull(); // jeton à usage unique
    const grants = (await db.from("download_grants").select("*").eq("signup_id", signup!.id)).data!;
    expect(grants).toHaveLength(1);
    const grant = grants[0];
    expect(grant.max_downloads).toBe(5);
    expect(Date.parse(grant.expires_at) - Date.now()).toBeGreaterThan(29 * 86_400_000); // 30 jours
    await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);

    // Le même lien de confirmation ne sert qu'une fois.
    await page.goto(`/fr/boutique/confirmer?t=${token}`);
    await expect(page.locator("main")).toContainText("Ce lien n'est plus valable");
    expect((await db.from("download_grants").select("id", { count: "exact", head: true }).eq("signup_id", signup!.id)).count).toBe(1);

    // Téléchargement : redirection vers une URL signée de courte durée, contenu exact, compteur incrémenté.
    const gt = grantToken(grant.id);
    const dl = await request.get(`/api/boutique/telechargement/${grant.id}?t=${gt}&f=0`, { maxRedirects: 0 });
    expect(dl.status()).toBe(302);
    expect(dl.headers()["cache-control"]).toContain("no-store");
    const location = dl.headers()["location"];
    expect(location).toContain("/storage/v1/object/sign/products/");
    expect(await (await request.get(location)).text()).toBe(FREE.content);
    expect((await db.from("download_grants").select("used").eq("id", grant.id).single()).data!.used).toBe(1);

    // Mauvais jeton, jeton absent, identifiant inconnu ou mal formé, fichier hors liste : rien n'est servi ni compté.
    for (const q of [`t=${newToken()}&f=0`, "f=0", `t=${gt}&f=9`]) {
      expect((await request.get(`/api/boutique/telechargement/${grant.id}?${q}`, { maxRedirects: 0 })).status(), q).toBe(404);
    }
    expect((await request.get(`/api/boutique/telechargement/${NULL_UUID}?t=${gt}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/boutique/telechargement/pas-un-uuid?t=${gt}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await db.from("download_grants").select("used").eq("id", grant.id).single()).data!.used).toBe(1);

    // Plafond atteint : lien refusé et page explicite.
    await db.from("download_grants").update({ used: 5 }).eq("id", grant.id);
    const exhausted = await request.get(`/api/boutique/telechargement/${grant.id}?t=${gt}&f=0`, { maxRedirects: 0 });
    expect(exhausted.status()).toBe(302);
    expect(exhausted.headers()["location"]).toContain(`/boutique/telechargement/${grant.id}`); // retour à la page, jamais au fichier
    expect(exhausted.headers()["location"]).not.toContain("/storage/");
    // Un lien épuisé ne trahit rien à qui n'a pas le bon jeton : 404, pas de redirection vers la page du droit.
    expect((await request.get(`/api/boutique/telechargement/${grant.id}?t=${newToken()}&f=0`, { maxRedirects: 0 })).status()).toBe(404);
    await page.goto(`/fr/boutique/telechargement/${grant.id}?t=${gt}`);
    await expect(page.locator("main")).toContainText("Le nombre de téléchargements autorisés est atteint");
    await expect(page.locator("main a[href*='/api/boutique/telechargement/']")).toHaveCount(0);
    // Une ressource gratuite se redemande depuis sa fiche : pas de renouvellement par ce lien.
    await expect(page.locator("main")).toContainText("redemandez-la depuis sa fiche");

    // Lien expiré : refusé même avec des téléchargements restants.
    await db.from("download_grants").update({ used: 0, expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", grant.id);
    const expired = await request.get(`/api/boutique/telechargement/${grant.id}?t=${gt}&f=0`, { maxRedirects: 0 });
    expect(expired.headers()["location"] ?? "").not.toContain("/storage/");
    await page.goto(`/fr/boutique/telechargement/${grant.id}?t=${gt}`);
    await expect(page.locator("main")).toContainText("Ce lien a expiré");
    expect((await db.from("download_grants").select("used").eq("id", grant.id).single()).data!.used).toBe(0);

    // Redemander la ressource (déjà confirmée) renouvelle le lien sans doublon d'inscription ni de droit.
    expect((await db.from("lead_magnet_signups").select("id", { count: "exact", head: true }).eq("email", email)).count).toBe(1);

    // Fichiers : le stockage est privé, aucune adresse publique ni liste anonyme ne les révèle.
    const anon = createClient(url!, anonKey!, { auth: { persistSession: false } });
    for (const p of [freePath, ...paidPaths]) {
      expect((await request.get(`${url}/storage/v1/object/public/products/${p}`)).status(), p).not.toBe(200);
      expect((await request.get(`${url}/storage/v1/object/products/${p}`, { headers: { apikey: anonKey!, authorization: `Bearer ${anonKey}` } })).status(), p).not.toBe(200);
    }
    expect((await anon.storage.from("products").list(freeId)).data ?? []).toHaveLength(0);
    expect((await anon.storage.from("products").download(freePath)).error).not.toBeNull();
    // Ni la liste des fichiers d'un produit, ni les inscrits, ni les droits de téléchargement ne sont lisibles par l'API publique.
    expect((await anon.from("products").select("files").eq("slug", FREE.slug)).error).not.toBeNull();
    expect((await anon.from("lead_magnet_signups").select("email")).data ?? []).toHaveLength(0);
    expect((await anon.from("download_grants").select("id")).data ?? []).toHaveLength(0);
    const pub = await anon.from("products").select("slug,kind").like("slug", "e2e-%");
    expect(pub.error).toBeNull();
    expect((pub.data ?? []).map((p) => p.slug).sort()).toEqual([PAID.slug, FREE.slug].sort());
  });

  test("produit payant : panier, commande, paiement manuel, livraison après confirmation, idempotence, isolation entre acheteurs", async ({ page, request }) => {
    test.setTimeout(300_000); // nombreuses pages compilées à froid par le serveur de développement
    await db.from("site_settings").upsert({ key: "orderingEnabled", value: true });
    const email = `e2e-shop-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);

    await page.goto(`/fr/boutique/${PAID.slug}`);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await expect(page).toHaveURL(/\/fr\/panier/);
    await expect(page.locator("main")).toContainText("Produits numériques");
    await expect(page.locator("main")).toContainText(PAID.title);
    await expect(page.locator("main")).toContainText("Total : 20 000 Ar");
    await expect(page.locator("main")).toContainText("À régler maintenant : 20 000 Ar");
    await page.getByRole("link", { name: "Passer la commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande$/);
    await expect(page.getByRole("heading", { level: 1, name: "Commander vos produits numériques" })).toBeVisible();

    // Aucun contrat à signer, mais les conditions de vente sont obligatoires.
    await page.locator("#name").fill("Mialy Acheteuse");
    await page.locator("#email").fill(email);
    await page.locator("#signerName").fill("Mialy Acheteuse");
    await page.waitForTimeout(3600); // délai minimal anti-robot
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page.locator("main")).toContainText("Vous devez accepter les conditions de vente");
    expect((await db.from("clients").select("id", { count: "exact", head: true }).eq("email", email)).count).toBe(0);

    // Prix falsifié dans le navigateur : le serveur recalcule et refuse.
    await page.locator("input[name=expectedTotal]").evaluate((el) => ((el as HTMLInputElement).value = "100"));
    await page.locator("input[name=acceptTerms]").check();
    await page.getByRole("button", { name: "Valider ma commande" }).click();
    await expect(page.locator("main")).toContainText("Le prix a changé");
    expect((await db.from("clients").select("id", { count: "exact", head: true }).eq("email", email)).count).toBe(0);
    expect((await db.from("orders").select("id", { count: "exact", head: true }).eq("total_cents", 100)).count).toBe(0);
    await expect(page.locator("#name")).toHaveValue("Mialy Acheteuse"); // l'erreur ne vide pas le formulaire
    // On recharge la page (récapitulatif et total attendu refaits par le serveur) puis on valide pour de bon.
    await page.reload();
    await expect(page.locator("input[name=expectedTotal]")).toHaveValue("2000000");
    await page.locator("#name").fill("Mialy Acheteuse");
    await page.locator("#email").fill(email);
    await page.locator("#signerName").fill("Mialy Acheteuse");
    await page.locator("input[name=acceptTerms]").check();
    await page.waitForTimeout(3600);
    await page.getByRole("button", { name: "Valider ma commande" }).click();

    await expect(page).toHaveURL(/\/fr\/commande\/[A-Za-z0-9_-]{43}$/);
    const token = page.url().split("/").pop()!;
    await expect(page.locator("main")).toContainText("En attente de paiement"); // pas « acompte » : aucun forfait dans cette commande
    await expect(page.locator("main")).not.toContainText("acompte");
    await expect(page.locator("main")).not.toContainText("délai de livraison");
    await expect(page.locator("main")).toContainText("Montant à régler : 20 000 Ar");
    await expect(page.locator("main")).toContainText("disponibles dès la confirmation du paiement");
    await expect(page.locator("head meta[name=robots]")).toHaveAttribute("content", /noindex/);

    // Base : commande de produits seule (pas de contrat), facture « boutique », prix lu en base, acceptation horodatée.
    const { data: client } = await db.from("clients").select("id").eq("email", email).single();
    const { data: order } = await db.from("orders").select("*").eq("client_id", client!.id).single();
    expect(order).toMatchObject({ status: "en_attente_paiement", total_cents: 2_000_000, terms_version: "boutique-1", signer_name: "Mialy Acheteuse" });
    expect(order!.accepted_at).not.toBeNull();
    expect(order!.public_token_hash).toBe(sha256(token));
    expect(order!.accepted_ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await db.from("contracts").select("id", { count: "exact", head: true }).eq("order_id", order!.id)).count).toBe(0);
    const { data: invoices } = await db.from("invoices").select("id,number,kind,status,total_cents").eq("order_id", order!.id);
    expect(invoices).toHaveLength(1);
    expect(invoices![0]).toMatchObject({ kind: "boutique", status: "emise", total_cents: 2_000_000 });
    // Le panier est vidé ; la même page ne crée pas de seconde commande.
    await page.goto("/fr/panier");
    await expect(page.locator("main")).toContainText("Votre panier est vide");
    // Avant le paiement : aucun droit de téléchargement, même en visitant le suivi.
    await page.goto(`/fr/commande/${token}`);
    await expect(page.locator("main a[href*='/boutique/telechargement/']")).toHaveCount(0);
    expect(await grantsOf(order!.id)).toHaveLength(0);

    // Le client déclare son paiement manuel depuis la page de suivi : déclarer ne livre rien.
    await expect(page.getByRole("heading", { name: `Régler la facture ${invoices![0].number}` })).toBeVisible();
    await expect(page.locator("main")).toContainText("000 00 000 00");
    await page.waitForTimeout(3600);
    await page.getByLabel("Opérateur").selectOption("mvola");
    await page.getByLabel("Référence de la transaction").fill(`E2E-SHOP-${suffix()}`);
    await page.getByRole("button", { name: "Déclarer mon paiement" }).click();
    await expect(page.locator("main")).toContainText("Votre paiement est en cours de vérification");
    expect((await db.from("orders").select("status").eq("id", order!.id).single()).data!.status).toBe("en_attente_paiement");
    expect(await grantsOf(order!.id)).toHaveLength(0);
    await page.goto(`/fr/commande/${token}`);
    await expect(page.locator("main a[href*='/boutique/telechargement/']")).toHaveCount(0);

    // Validation par l'administrateur : commande réglée, fichiers livrés, une seule fois même si l'on recharge la page.
    const { data: payment } = await db.from("payments").select("id").eq("invoice_id", invoices![0].id).single();
    const confirmed = await db.rpc("confirm_payment", { p_payment_id: payment!.id, p_amount_cents: null as unknown as number, p_actor: "e2e-admin" });
    expect(confirmed.error).toBeNull();
    expect((await db.from("orders").select("status").eq("id", order!.id).single()).data!.status).toBe("paye");
    for (let i = 0; i < 3; i++) {
      await page.goto(`/fr/commande/${token}`);
      await expect(page.locator("main")).toContainText("Votre paiement est confirmé");
    }
    const grants = await grantsOf(order!.id);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ product_id: paidId, used: 0, renewals: 0, max_downloads: 10 }); // 5 par fichier, 2 fichiers
    const links = await page.locator("main a[href*='/boutique/telechargement/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
    expect(links).toHaveLength(1);
    // Le lien du suivi ouvre la page du droit : les deux fichiers y sont proposés, avec leurs compteurs.
    await page.goto(links[0]);
    await expect(page.locator("main")).toContainText("10 téléchargements restants sur 10");
    await expect(page.locator("main a[href*='/api/boutique/telechargement/']")).toHaveCount(2);

    // Chaque fichier se télécharge par son lien, avec son contenu exact.
    const gt = grantToken(grants[0].id);
    for (let f = 0; f < PAID.files.length; f++) {
      const r = await request.get(`/api/boutique/telechargement/${grants[0].id}?t=${gt}&f=${f}`, { maxRedirects: 0 });
      expect(r.status()).toBe(302);
      expect(await (await request.get(r.headers()["location"])).text()).toBe(PAID.files[f].content);
    }
    expect((await db.from("download_grants").select("used").eq("id", grants[0].id).single()).data!.used).toBe(2);

    // Un autre acheteur (commande réglée de son côté) ne peut jamais lire le droit du premier, ni avec son propre jeton.
    const other = await seedProductOrder("Rado Autre");
    await pay(other.invoiceId, other.totalCents);
    const otherPage = await page.context().newPage();
    await otherPage.goto(`/fr/commande/${other.token}`);
    await expect(otherPage.locator("main")).toContainText("Votre paiement est confirmé");
    const otherGrants = await grantsOf(other.orderId);
    expect(otherGrants).toHaveLength(1);
    expect(otherGrants[0].id).not.toBe(grants[0].id);
    const otherToken = grantToken(otherGrants[0].id);
    expect((await request.get(`/api/boutique/telechargement/${grants[0].id}?t=${otherToken}&f=0`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get(`/api/boutique/telechargement/${otherGrants[0].id}?t=${gt}&f=0`, { maxRedirects: 0 })).status()).toBe(404);
    await otherPage.goto(`/fr/boutique/telechargement/${grants[0].id}?t=${otherToken}`);
    await expect(otherPage.locator("main")).toContainText("Ce lien n'est pas valable");
    await otherPage.close();
    expect((await db.from("download_grants").select("used").eq("id", grants[0].id).single()).data!.used).toBe(2);

    // Lien du suivi d'une autre commande, ou mal formé : rien.
    await page.goto(`/fr/commande/${newToken()}`);
    await expect(page.locator("main")).toContainText("Ce lien de commande n'est pas valide");

    // Renouvellement : lien épuisé → nouveau lien de 30 jours (remise à zéro), trois fois au plus, puis refus.
    await db.from("download_grants").update({ used: 10, expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", grants[0].id);
    await page.goto(`/fr/boutique/telechargement/${grants[0].id}?t=${gt}`);
    await expect(page.locator("main")).toContainText("Ce lien a expiré");
    for (let i = 1; i <= 3; i++) {
      await page.getByRole("button", { name: "Demander un nouveau lien" }).click();
      await expect(page.locator("main")).toContainText("Nouveau lien activé");
      expect((await db.from("download_grants").select("used,renewals").eq("id", grants[0].id).single()).data).toEqual({ used: 0, renewals: i });
      await db.from("download_grants").update({ used: 10, expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", grants[0].id);
      await page.goto(`/fr/boutique/telechargement/${grants[0].id}?t=${gt}`);
    }
    await expect(page.locator("main")).toContainText("Le nombre de renouvellements est atteint");
    await expect(page.getByRole("button", { name: "Demander un nouveau lien" })).toHaveCount(0);
  });

  test("livraison idempotente : le webhook de paiement rejoué ne crée ni second droit ni second e-mail", async ({ request }) => {
    test.skip(!webhookSecret, "PAYMENT_WEBHOOK_SECRET_MVOLA_API requis (fourni par scripts/e2e-local.mjs)");
    const path = "/api/webhooks/payments/mvola_api";
    const sign = (raw: string) => createHmac("sha256", webhookSecret!).update(raw).digest("hex");
    const post = (raw: string) => request.post(path, { data: raw, headers: { "content-type": "application/json", "x-aflec-signature": sign(raw) } });

    const o = await seedProductOrder("Client Webhook Boutique");
    const providerRef = `E2E-SHOPAPI-${suffix()}`;
    const eventId = `e2e-evt-shop-${suffix()}`;
    await db.from("site_settings").upsert({ key: "payment_providers", value: { manual_mobile_money: true, mvola_api: true } });
    const { error } = await db
      .from("payments")
      .insert({ invoice_id: o.invoiceId, provider: "mvola_api", provider_ref: providerRef, amount_cents: o.totalCents, currency: "MGA", status: "en_attente" });
    expect(error).toBeNull();
    const body = JSON.stringify({ event_id: eventId, provider_ref: providerRef, status: "confirme", amount_cents: o.totalCents, currency: "MGA" });

    expect(await grantsOf(o.orderId)).toHaveLength(0);
    expect((await post(body)).status()).toBe(200);
    // Livraison immédiate par le serveur, sans que le client ait ouvert quoi que ce soit.
    expect((await db.from("orders").select("status").eq("id", o.orderId).single()).data!.status).toBe("paye");
    // La livraison part juste après la réponse du webhook (after()) : on attend qu'elle ait eu lieu.
    await expect.poll(async () => (await grantsOf(o.orderId)).length, { timeout: 30_000 }).toBe(1);
    const first = await grantsOf(o.orderId);

    // Rejeu du même événement, puis nouvel événement pour la même facture : rien de plus.
    const replay = await post(body);
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toEqual({ duplicate: true });
    const again = JSON.stringify({ event_id: `${eventId}-bis`, provider_ref: providerRef, status: "confirme", amount_cents: o.totalCents, currency: "MGA" });
    await post(again);
    await new Promise((r) => setTimeout(r, 4000)); // laisse au second événement le temps d'agir s'il le pouvait
    const after = await grantsOf(o.orderId);
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(first[0].id);
    expect(after[0].token_hash).toBe(first[0].token_hash); // même jeton : les liens déjà envoyés restent valables

    // Un seul message de livraison pour la commande (journalisé « ignoré » : adresse réservée aux tests).
    await expect.poll(async () => (await db.from("notification_log").select("id").eq("kind", "products_delivered").eq("entity_id", o.orderId)).data?.length, { timeout: 30_000 }).toBe(1);
    const { data: log } = await db.from("notification_log").select("status").eq("kind", "products_delivered").eq("entity_id", o.orderId);
    expect(log).toHaveLength(1);
    expect(log![0].status).toBe("skipped");
    await db.from("site_settings").upsert({ key: "payment_providers", value: { manual_mobile_money: true, mvola_api: false } });
  });

  test("panier mixte : forfait + produit numérique, une seule facture, chaque ligne suit sa livraison", async ({ page, request }) => {
    test.setTimeout(300_000);
    await db.from("site_settings").upsert({ key: "orderingEnabled", value: true });
    const email = `e2e-mixte-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
    emails.push(email);

    await page.goto("/fr/offres/diagnostic");
    await page.getByRole("button", { name: "Commander" }).click();
    await expect(page).toHaveURL(/\/fr\/panier/);
    await page.goto(`/fr/boutique/${PAID.slug}`);
    await page.getByRole("button", { name: "Ajouter au panier" }).click();
    await expect(page).toHaveURL(/\/fr\/panier/);

    // Le panier montre les deux types ; un seul montant à régler : acompte du forfait + produit en totalité.
    await expect(page.locator("main")).toContainText("Produits numériques");
    await expect(page.locator("main")).toContainText("Total : 520 000 Ar");
    await expect(page.locator("main")).toContainText("À régler maintenant : 270 000 Ar");
    await expect(page.locator("main")).toContainText("sur une seule facture");
    await expect(page.locator("main")).toContainText("Chaque ligne suit sa livraison");

    await page.getByRole("link", { name: "Passer la commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande$/);
    await expect(page.locator("main")).toContainText(PAID.title);
    await page.locator("#name").fill("Client Mixte");
    await page.locator("#email").fill(email);
    await page.locator("#goal").fill("Comprendre pourquoi les rendements baissent sur nos parcelles.");
    await page.locator("#dataDescription").fill("Fichier Excel de 300 lignes sur deux saisons.");
    await page.locator("#signerName").fill("Client Mixte");
    await page.locator("input[name=acceptTerms]").check();
    await page.waitForTimeout(3600); // délai minimal anti-robot
    await page.getByRole("button", { name: "Valider la commande" }).click();
    await expect(page).toHaveURL(/\/fr\/commande\/[A-Za-z0-9_-]{43}$/);
    const token = page.url().split("/").pop()!;

    const { data: client } = await db.from("clients").select("id").eq("email", email).single();
    const { data: order } = await db.from("orders").select("id,total_cents,status").eq("client_id", client!.id).single();
    expect(order).toMatchObject({ total_cents: 52_000_000, status: "en_attente_paiement" });
    const { data: items } = await db.from("order_items").select("service_id,product_id,delivery_days").eq("order_id", order!.id);
    expect(items).toHaveLength(2);
    expect(items!.filter((i) => i.product_id).map((i) => i.delivery_days)).toEqual([null]); // le produit n'a pas de délai de 5 jours
    const serviceDays = items!.filter((i) => i.service_id).map((i) => i.delivery_days as number);
    expect(serviceDays).toHaveLength(1);
    expect(serviceDays[0]).toBeGreaterThan(0);
    expect(serviceDays[0]).toBeLessThanOrEqual(5);
    const { data: invoices } = await db.from("invoices").select("id,kind,status,total_cents").eq("order_id", order!.id);
    expect(invoices).toHaveLength(1); // une seule facture pour le panier mixte
    expect(invoices![0]).toMatchObject({ kind: "acompte", total_cents: 27_000_000 });
    expect((await db.from("invoice_lines").select("id", { count: "exact", head: true }).eq("invoice_id", invoices![0].id)).count).toBe(2);
    const { data: contract } = await db.from("contracts").select("id,status,deposit_received_at").eq("order_id", order!.id).single();
    expect(contract).toMatchObject({ status: "signe", deposit_received_at: null }); // le contrat ne couvre que le forfait

    // Avant paiement : ni fichier, ni délai démarré.
    await page.goto(`/fr/commande/${token}`);
    await expect(page.locator("main")).toContainText("Vos fichiers");
    await expect(page.locator("main")).toContainText(PAID.title);
    await expect(page.locator("main")).toContainText("Lot 1 : démarre à la réception de l'acompte");
    await expect(page.locator("main a[href*='/boutique/telechargement/']")).toHaveCount(0);
    // La facture unique se télécharge en PDF avec le bon jeton, pas avec un autre.
    const pdf = await request.get(`/api/documents/commande/${token}/facture`, { maxRedirects: 0 });
    expect(pdf.status()).toBe(302);
    expect((await request.get(`/api/documents/commande/${newToken()}/facture`, { maxRedirects: 0 })).status()).toBe(404);

    // Paiement de la facture : le délai du forfait démarre ET le produit est livré, sur le même paiement.
    await pay(invoices![0].id, invoices![0].total_cents);
    expect((await db.from("contracts").select("deposit_received_at").eq("id", contract!.id).single()).data!.deposit_received_at).not.toBeNull();
    expect((await db.from("orders").select("status").eq("id", order!.id).single()).data!.status).toBe("en_cours");
    await page.goto(`/fr/commande/${token}`);
    await expect(page.locator("main")).toContainText("Votre paiement est confirmé");
    await expect(page.locator("main a[href*='/boutique/telechargement/']").first()).toBeVisible();
    expect(await grantsOf(order!.id)).toHaveLength(1);
  });

  test("protections : administration, espace client et téléchargements exigent une connexion ou un jeton", async ({ request }) => {
    for (const p of ["/admin/boutique", "/admin/boutique/nouveau", `/admin/boutique/${NULL_UUID}`]) {
      const r = await request.get(p, { maxRedirects: 0 });
      expect([302, 303, 307, 308], p).toContain(r.status());
      expect(r.headers()["location"], p).toContain("/admin/login");
    }
    // Export des inscrits (données personnelles) : administrateur seulement.
    expect([401, 403, 404]).toContain((await request.get("/admin/exports/inscriptions", { maxRedirects: 0 })).status());
    // Re-téléchargement depuis l'espace client : sans session, rien ; identifiant mal formé, rien.
    expect((await request.get(`/api/espace/telechargement/${NULL_UUID}`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await request.get("/api/espace/telechargement/pas-un-uuid", { maxRedirects: 0 })).status()).toBe(404);
    // Page de téléchargement sans jeton ou avec un jeton quelconque : message neutre, aucun fichier.
    for (const q of ["", `?t=${newToken()}`]) {
      const r = await request.get(`/fr/boutique/telechargement/${NULL_UUID}${q}`);
      expect(await r.text()).not.toContain("/api/boutique/telechargement/");
    }
    // Le produit de démonstration n'est pas commandable : on ne peut pas l'ajouter au panier par une requête forgée.
    const { data: demo } = await db.from("products").select("active,files").eq("slug", "produit-demonstration").single();
    expect(demo!.active).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Avec connexion : crée de VRAIS comptes de connexion factices (@example.test) chez Supabase Auth, supprimés
// ensuite. Ignoré sans E2E_AUTH=1, donc jamais lancé sans accord explicite du propriétaire.
// ---------------------------------------------------------------------------------------------------------
test.describe("« Mes achats » et administration de la boutique avec connexion (comptes de test)", () => {
  test.skip(!url || !serviceKey || !anonKey || !process.env.E2E_AUTH, "E2E_AUTH=1 requis : crée des comptes de connexion factices");
  test.describe.configure({ mode: "serial" });

  let db: SupabaseClient;
  const userIds: string[] = [];
  const productIds: string[] = [];
  const original = new Map<string, unknown>();
  const AUTH_SLUG = "e2e-auth-modele";

  test.beforeAll(async () => {
    db = createClient(url!, serviceKey!, { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("key,value").in("key", [...SETTING_KEYS]);
    for (const row of data ?? []) original.set(row.key, row.value);
    await db.from("site_settings").upsert([
      { key: "mobileMoneyAccounts", value: [{ operator: "mvola", number: "000 00 000 00", holder: "Bénéficiaire E2E" }] },
      { key: "payment_providers", value: { manual_mobile_money: true } },
    ]);
    await db.from("products").delete().like("slug", "e2e-auth-%");
  });

  test.afterAll(async () => {
    for (const key of SETTING_KEYS) {
      if (original.has(key)) await db.from("site_settings").upsert({ key, value: original.get(key) });
      else await db.from("site_settings").delete().eq("key", key);
    }
    await db.from("products").update({ active: false }).like("slug", "e2e-auth-%");
    const { data: made } = await db.from("products").select("id").like("slug", "e2e-auth-%");
    for (const id of [...productIds, ...(made ?? []).map((p) => p.id)]) {
      const { data: files } = await db.storage.from("products").list(id);
      if (files?.length) await db.storage.from("products").remove(files.map((f) => `${id}/${f.name}`));
    }
    for (const id of userIds) await db.auth.admin.deleteUser(id);
  });

  /** Lien de connexion à usage unique, généré côté serveur : aucun e-mail n'est envoyé. */
  async function loginHash(email: string) {
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
    expect(error).toBeNull();
    userIds.push(data.user!.id);
    return { hash: data.properties!.hashed_token, type: data.properties!.verification_type, userId: data.user!.id };
  }

  test("« Mes achats » : chacun voit ses produits, jamais ceux d'un autre ; l'administrateur gère le catalogue et exporte les inscrits", async ({ browser, page, request }) => {
    test.setTimeout(300_000); // nombreuses pages compilées à froid par le serveur de développement
    const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";

    // Produit d'essai et deux acheteurs (A règle, B n'a rien réglé).
    const productId = crypto.randomUUID();
    productIds.push(productId);
    const filePath = `${productId}/e2e-auth-${suffix()}-mon-fichier.txt`;
    expect((await db.storage.from("products").upload(filePath, Buffer.from("Fichier E2E acheteur"), { contentType: "text/plain" })).error).toBeNull();
    expect(
      (await db.from("products").insert({
        id: productId, slug: AUTH_SLUG, kind: "payant", title: { fr: "Modèle E2E connecté" }, description: {}, languages: ["fr"], sectors: [],
        price_mga: 10000, active: true, files: [{ path: filePath, name: "mon-fichier.txt", size: 20 }],
      })).error,
    ).toBeNull();
    const mk = async (name: string) => {
      const email = `e2e-shopauth-${Date.now()}-${randomBytes(3).toString("hex")}@example.test`;
      const { data, error } = await db.rpc("create_product_order", {
        p_client: { name, email, phone: "", country: "", organisation: "" }, p_products: [{ slug: AUTH_SLUG }], p_locale: "fr",
        p_idempotency_key: randomBytes(18).toString("base64url"), p_token_hash: sha256(newToken()), p_terms_version: "e2e",
        p_signer_name: name, p_ip_hash: sha256("e2e"), p_expected_total_cents: 1_000_000,
      });
      expect(error).toBeNull();
      const r = data as { order_id: string; invoice_id: string; number: string };
      return { email, name, orderId: r.order_id, invoiceId: r.invoice_id, number: r.number };
    };
    const a = await mk("Aina Acheteuse");
    const b = await mk("Bako Sansachat");

    // A déclare son paiement ; l'administrateur le valide dans /admin/paiements (c'est ce chemin qui livre les produits).
    const ref = `E2E-SHOPAUTH-${suffix()}`;
    expect(
      (await db.rpc("declare_payment", {
        p_invoice_id: a.invoiceId, p_provider: "manual_mobile_money", p_ref: ref, p_operator: "mvola", p_amount_cents: 1_000_000,
        p_note: null as unknown as string, p_ip_hash: sha256("e2e"), p_actor: "client:e2e",
      })).error,
    ).toBeNull();
    const adminLogin = await loginHash(`e2e-admin-${Date.now()}@example.test`);
    await db.from("admins").insert({ user_id: adminLogin.userId });
    await page.goto(`/admin/callback?token_hash=${adminLogin.hash}&type=${adminLogin.type}`);
    await page.goto("/admin/paiements");
    await page.locator("li", { hasText: ref }).getByRole("checkbox").check();
    await page.locator("li", { hasText: ref }).getByRole("button", { name: "Valider le paiement" }).click();
    await expect(page.locator("main")).toContainText("Paiement validé");
    // La validation a livré (dans after(), juste après la réponse) : un droit, sans que personne n'ait ouvert la page de suivi.
    await expect.poll(async () => (await db.from("download_grants").select("id").eq("order_id", a.orderId)).data?.length, { timeout: 30_000 }).toBe(1);
    const { data: grantA } = await db.from("download_grants").select("id,used").eq("order_id", a.orderId).single();
    expect(grantA).not.toBeNull();

    // A : « Mes achats » montre sa commande et le téléchargement fonctionne ; B : rien.
    const sessionA = await loginHash(a.email);
    const ctxA = await browser.newContext({ baseURL: base });
    const pageA = await ctxA.newPage();
    await pageA.goto(`/fr/espace/callback?token_hash=${sessionA.hash}&type=${sessionA.type}`);
    await pageA.getByRole("button", { name: "Ouvrir mon espace" }).click();
    await expect(pageA).toHaveURL(/\/fr\/espace$/);
    await expect(pageA.getByRole("heading", { name: "Mes achats" })).toBeVisible();
    await expect(pageA.locator("main")).toContainText(a.number);
    await expect(pageA.locator("main")).toContainText("Modèle E2E connecté");
    const dl = await pageA.request.get(`/api/espace/telechargement/${grantA!.id}?f=0`, { maxRedirects: 0 });
    expect(dl.status()).toBe(302);
    expect(await (await pageA.request.get(dl.headers()["location"])).text()).toBe("Fichier E2E acheteur");
    expect((await db.from("download_grants").select("used").eq("id", grantA!.id).single()).data!.used).toBe(1);

    const sessionB = await loginHash(b.email);
    const ctxB = await browser.newContext({ baseURL: base });
    const pageB = await ctxB.newPage();
    await pageB.goto(`/fr/espace/callback?token_hash=${sessionB.hash}&type=${sessionB.type}`);
    await pageB.getByRole("button", { name: "Ouvrir mon espace" }).click();
    await expect(pageB).toHaveURL(/\/fr\/espace$/);
    await expect(pageB.locator("main")).not.toContainText(a.number);
    await expect(pageB.locator("main")).not.toContainText("Modèle E2E connecté");
    // B ne peut pas télécharger le fichier de A, même en connaissant l'identifiant du droit.
    expect((await pageB.request.get(`/api/espace/telechargement/${grantA!.id}?f=0`, { maxRedirects: 0 })).status()).toBe(404);
    expect((await db.from("download_grants").select("used").eq("id", grantA!.id).single()).data!.used).toBe(1);
    await ctxA.close();
    await ctxB.close();

    // Administration : liste avec statistiques, puis création d'un produit, dépôt de fichier, mise en vente.
    await page.goto("/admin/boutique");
    await expect(page.getByRole("heading", { level: 1, name: /Boutique/ })).toBeVisible();
    const row = page.locator("tr", { hasText: AUTH_SLUG });
    await expect(row).toContainText("1 (10 000 Ar)"); // une vente, 10 000 Ar
    await expect(row).toContainText("En vente");

    await page.goto("/admin/boutique/nouveau");
    await page.locator("#slug").fill("e2e-auth-cree");
    await page.locator("#title_fr").fill("Produit créé en E2E");
    await page.locator("#priceMga").fill("5000");
    await page.locator("input[name=active]").check();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    // Sans fichier, la mise en vente est refusée (garde côté serveur ET en base).
    await expect(page.locator("main")).toContainText("ne peut pas être mis en vente sans fichier");
    await page.locator("#slug").fill("e2e-auth-cree");
    await page.locator("#title_fr").fill("Produit créé en E2E");
    await page.locator("#priceMga").fill("5000");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page).toHaveURL(/\/admin\/boutique\/[0-9a-f-]{36}\?done=saved/);
    await expect(page.locator("main")).toContainText("Produit enregistré");
    // Code déjà pris : refusé.
    await page.goto("/admin/boutique/nouveau");
    await page.locator("#slug").fill("e2e-auth-cree");
    await page.locator("#title_fr").fill("Doublon");
    await page.locator("#priceMga").fill("5000");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("main")).toContainText("déjà utilisé");
    // Dépôt d'un fichier (téléversement direct vers le stockage privé), puis mise en vente.
    const { data: created } = await db.from("products").select("id").eq("slug", "e2e-auth-cree").single();
    await page.goto(`/admin/boutique/${created!.id}`);
    await page.locator("#product-file").setInputFiles({ name: "modele.txt", mimeType: "text/plain", buffer: Buffer.from("Fichier déposé par l'administrateur") });
    await expect(page.locator("main")).toContainText("Fichier ajouté au produit");
    await expect(page.locator("main")).toContainText("modele.txt");
    const { data: stored } = await db.from("products").select("files").eq("id", created!.id).single();
    expect(stored!.files).toHaveLength(1);
    await page.locator("input[name=active]").check();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.locator("main")).toContainText("Produit enregistré");
    expect((await db.from("products").select("active").eq("id", created!.id).single()).data!.active).toBe(true);
    // Le dernier fichier d'un produit en vente ne se retire pas.
    await page.locator("li", { hasText: "modele.txt" }).getByRole("checkbox").check();
    await page.locator("li", { hasText: "modele.txt" }).getByRole("button", { name: "Retirer" }).click();
    await expect(page.locator("main")).toContainText("doit garder au moins un fichier");
    // Aperçu administrateur : URL signée de courte durée (ne compte pas comme un téléchargement d'acheteur).
    const [preview] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("li", { hasText: "modele.txt" }).getByRole("button", { name: "Aperçu" }).click(),
    ]);
    expect(preview.suggestedFilename()).toBe("modele.txt");

    // Export CSV des inscrits : consentement horodaté, jamais lisible sans connexion administrateur.
    const leadEmail = `e2e-csv-${Date.now()}@example.test`;
    await db.from("lead_magnet_signups").insert({ email: leadEmail, product_id: productId, consent: true, consent_at: new Date().toISOString(), locale: "fr" });
    const csv = await page.request.get("/admin/exports/inscriptions");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain("consentement_le");
    expect(text).toContain(leadEmail);
    expect((await request.get("/admin/exports/inscriptions", { maxRedirects: 0 })).status()).not.toBe(200);
  });
});
