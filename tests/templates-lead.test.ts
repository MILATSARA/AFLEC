import { describe, expect, it } from "vitest";
import { applicantMail, escapeHtml, newsletterConfirmMail, newsletterMail, ownerMail } from "@/lib/resend/templates";
import { leadSchema } from "@/lib/validation/lead";

const base = {
  fullName: "Test <b>Nom</b>",
  organisation: "",
  email: "test@example.com",
  phone: "",
  sector: "agriculture",
  service: "diagnostic",
  message: "Un message assez long pour passer la validation.",
};

describe("e-mails trilingues", () => {
  it("rédige l'accusé de réception dans la langue du demandeur", () => {
    const fr = applicantMail({ ...base, locale: "fr" }, 48, "Diagnostic Data");
    const en = applicantMail({ ...base, locale: "en" }, 48, "Data Diagnostic");
    const mg = applicantMail({ ...base, locale: "mg" }, 48, "Diagnostika");
    expect(fr.subject).toMatch(/reçu/);
    expect(en.subject).toMatch(/received/);
    expect(mg.subject).toMatch(/voaray/);
    for (const m of [fr, en, mg]) {
      expect(m.html.length).toBeGreaterThan(50);
      expect(m.text).toContain("5");
    }
  });

  it("échappe le HTML saisi par le visiteur", () => {
    expect(escapeHtml(`<script>"x"</script>`)).toBe("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    const owner = ownerMail({ ...base, locale: "mg" });
    expect(owner.html).not.toContain("<b>Nom</b>");
    expect(owner.html).toContain("&lt;b&gt;Nom&lt;/b&gt;");
  });

  it("envoie le lien de confirmation de la newsletter dans chaque langue", () => {
    const url = "https://exemple.test/mg/newsletter/confirmer?token=abc";
    for (const l of ["fr", "en", "mg"] as const) {
      const m = newsletterConfirmMail(l, url);
      expect(m.html).toContain(url);
      expect(m.text).toContain(url);
    }
  });

  it("place le lien de désinscription dans chaque envoi, en HTML et en texte", () => {
    const unsub = "https://exemple.test/fr/newsletter/desinscription?id=1&sig=2";
    for (const l of ["fr", "en", "mg"] as const) {
      const m = newsletterMail(l, "Sujet", "Premier paragraphe\n\nSecond <i>paragraphe</i>", unsub);
      expect(m.html).toContain(`href="${unsub.replace(/&/g, "&amp;")}"`);
      expect(m.text).toContain(unsub);
      expect(m.html).toContain("&lt;i&gt;");
    }
  });
});

describe("validation du formulaire de contact", () => {
  const valid = { ...base, consent: true, locale: "mg" };

  it("accepte le malagasy", () => {
    expect(leadSchema.safeParse(valid).success).toBe(true);
  });

  it("refuse une langue inconnue et l'absence de consentement", () => {
    expect(leadSchema.safeParse({ ...valid, locale: "de" }).success).toBe(false);
    expect(leadSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
  });
});
