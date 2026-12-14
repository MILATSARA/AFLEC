// Lance les tests E2E contre un serveur de développement local branché sur la base distante.
// La clé service_role est lue à la volée (CLI Supabase déjà connecté) et ne vit que dans la mémoire
// de ce processus et de ses enfants : jamais affichée, jamais écrite sur le disque.
//   node scripts/e2e-local.mjs e2e/commercial.spec.ts
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ref = process.env.SUPABASE_PROJECT_REF ?? "zivdjhnrngvbnubowvfj";
const shell = process.platform === "win32";

const raw = execFileSync("npx", ["supabase", "projects", "api-keys", "--project-ref", ref, "-o", "json"], { shell, encoding: "utf8" });
const keys = JSON.parse(raw.slice(raw.indexOf("[")));
const pick = (name) => keys.find((k) => k.name === name)?.api_key;
const service = pick("service_role");
const anon = pick("anon");
if (!service || !anon) {
  console.error("Clés Supabase introuvables : lancez « npx supabase login » puis réessayez.");
  process.exit(2);
}

const env = {
  ...process.env,
  E2E_START_SERVER: "1",
  // Navigateur déjà installé (Edge sous Windows) : évite de télécharger Chromium.
  E2E_CHANNEL: process.env.E2E_CHANNEL ?? "msedge",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
  SUPABASE_SERVICE_ROLE_KEY: service,
  IP_HASH_SALT: randomBytes(16).toString("hex"),
  NEWSLETTER_SECRET: randomBytes(32).toString("hex"),
  // Secrets éphémères des routes protégées (rappels planifiés, webhook du fournisseur de test) : jamais réutilisés.
  CRON_SECRET: randomBytes(24).toString("hex"),
  PAYMENT_WEBHOOK_SECRET_MVOLA_API: randomBytes(24).toString("hex"),
  // Aucun e-mail réel pendant les tests : pas de clé Resend dans cet environnement.
  RESEND_API_KEY: "",
  RESEND_FROM: "",
  LEAD_NOTIFY_TO: "",
};

const args = process.argv.slice(2);
const since = new Date(Date.now() - 60_000).toISOString();
const r = spawnSync("pnpm", ["exec", "playwright", "test", ...args], { stdio: "inherit", env, shell });

// Nettoyage final : supprime les lignes de test que l'API ne peut pas effacer (triggers d'immutabilité).
// Désactivable avec E2E_SKIP_CLEANUP=1.
if (!process.env.E2E_SKIP_CLEANUP) {
  const dir = mkdtempSync(join(tmpdir(), "aflec-e2e-"));
  try {
    const file = join(dir, "cleanup.sql");
    writeFileSync(file, readFileSync(new URL("./e2e-cleanup.sql", import.meta.url), "utf8").replaceAll("__SINCE__", since));
    const out = execFileSync("npx", ["supabase", "db", "query", `--remote=${ref}`, "--yes", "-f", file], { shell, encoding: "utf8" });
    const m = out.match(/"rows":\s*\[([\s\S]*?)\]/);
    console.log("Nettoyage E2E terminé :", m ? m[1].replace(/\s+/g, " ").trim() : "ok");
  } catch {
    console.error("Nettoyage E2E impossible : lancez scripts/e2e-cleanup.sql manuellement (remplacez __SINCE__).");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
process.exit(r.status ?? 1);
