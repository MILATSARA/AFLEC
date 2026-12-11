import { defineConfig, devices } from "@playwright/test";

/**
 * Tests de bout en bout : ils visent une URL déjà déployée ou un serveur local.
 *   E2E_BASE_URL   adresse du site (défaut http://localhost:3000)
 *   E2E_CHANNEL    navigateur installé à utiliser (ex. msedge ou chrome) au lieu de Chromium de Playwright
 * Le test du formulaire de contact lit aussi NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY
 * dans l'environnement du shell (jamais dans le dépôt) ; sans elles il est ignoré.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  // Le serveur de développement compile chaque page à la première visite : marge large.
  expect: { timeout: 45_000 },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    channel: process.env.E2E_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // E2E_START_SERVER=1 : démarre « next dev » (utilisé par scripts/e2e-local.mjs, qui fournit l'environnement).
  webServer: process.env.E2E_START_SERVER
    ? { command: "pnpm exec next dev -p 3000", url: "http://localhost:3000", reuseExistingServer: false, timeout: 180_000 }
    : undefined,
});
