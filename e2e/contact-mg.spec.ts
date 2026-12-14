import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

test.describe("formulaire de contact en malagasy", () => {
  test.skip(!url || !serviceKey, "NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis pour vérifier la ligne en base");

  test("l'envoi crée une ligne leads avec locale = mg", async ({ page }) => {
    const email = `e2e-${Date.now()}@example.test`;
    const db = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    try {
      await page.goto("/mg/contact");
      await expect(page.locator("html")).toHaveAttribute("lang", "mg");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mangataha diagnostika ny angon-drakitrao");

      await page.locator("#fullName").fill("Test E2E malagasy");
      await page.locator("#email").fill(email);
      await page.locator("#message").fill("Fitsapana automatique: fangatahana nosoratana amin'ny teny malagasy.");
      await page.locator("main input[name=consent]").check();

      // Le formulaire refuse un envoi plus rapide que 3 s (anti-robot) : on attend un peu plus.
      await page.waitForTimeout(3500);
      await page.getByRole("button", { name: "Alefaso ny fangatahako" }).click();
      await expect(page.locator("main").getByRole("status")).toContainText("Voaray ny fangatahana");

      const { data, error } = await db.from("leads").select("full_name,email,locale,consent,status").eq("email", email);
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data![0]).toMatchObject({ full_name: "Test E2E malagasy", locale: "mg", consent: true, status: "nouveau" });
    } finally {
      // Nettoyage : la ligne de test ne doit pas rester dans la base.
      await db.from("leads").delete().eq("email", email);
    }
  });
});
