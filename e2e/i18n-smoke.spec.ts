import { expect, test } from "@playwright/test";

const locales = ["fr", "en", "mg"] as const;
const paths = [
  "",
  "/offres",
  "/offres/diagnostic",
  "/methode",
  "/secteurs",
  "/realisations",
  "/ressources",
  "/faq",
  "/a-propos",
  "/contact",
  "/mentions-legales",
  "/confidentialite",
  "/cgv",
];

for (const locale of locales) {
  test(`les pages se chargent en ${locale} sans clé de traduction manquante`, async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && /MISSING_MESSAGE|INVALID_MESSAGE/.test(m.text())) problems.push(m.text());
    });
    page.on("pageerror", (e) => problems.push(e.message));

    for (const path of paths) {
      const response = await page.goto(`/${locale}${path}`);
      expect(response?.status(), `/${locale}${path}`).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
}

test("l'en-tête propose le sélecteur de langue et le menu au clavier", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/fr");
  const menu = page.locator("summary", { hasText: "Menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "MG" }).last()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "MG" }).last()).toBeHidden();
});
