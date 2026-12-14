import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

test.describe("newsletter à double consentement", () => {
  test.skip(!url || !serviceKey, "NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis pour vérifier la base");

  test("l'inscription reste en attente de confirmation et un faux jeton est refusé", async ({ page }) => {
    // Adresse en .test : l'e-mail de confirmation ne peut atteindre personne.
    const email = `e2e-nl-${Date.now()}@example.test`;
    const db = createClient(url!, serviceKey!, { auth: { persistSession: false } });

    try {
      await page.goto("/mg");
      const form = page.locator("footer form");
      await form.locator("#newsletter-email").fill(email);
      await form.locator("input[name=consent]").check();
      await page.waitForTimeout(3500); // délai minimal anti-robot
      await form.getByRole("button", { name: "Hisoratra anarana" }).click();
      await expect(page.locator("footer").getByRole("status")).toContainText("Misaotra");

      const { data, error } = await db
        .from("newsletter_subscribers")
        .select("locale,confirmed_at,unsubscribed_at,token_hash,token_sent_at")
        .eq("email", email);
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      const row = data![0];
      expect(row.locale).toBe("mg");
      expect(row.confirmed_at).toBeNull(); // pas d'abonnement sans clic de confirmation
      expect(row.unsubscribed_at).toBeNull();
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/); // seule l'empreinte est stockée
      expect(row.token_sent_at).not.toBeNull();

      // Ouvrir le lien ne confirme rien ; un faux jeton est refusé au clic.
      await page.goto(`/mg/newsletter/confirmer?token=${"A".repeat(43)}`);
      await page.getByRole("button", { name: "Hanamafy ny fisoratako anarana" }).click();
      await expect(page.locator("main").getByRole("alert")).toContainText("Tsy manan-kery intsony");

      const { data: after } = await db.from("newsletter_subscribers").select("confirmed_at").eq("email", email);
      expect(after![0].confirmed_at).toBeNull();
    } finally {
      await db.from("newsletter_subscribers").delete().eq("email", email);
    }
  });
});
