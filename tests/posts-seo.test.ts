import { describe, expect, it } from "vitest";
import { availableLocales, localizedEntries, pickLocalized, xmlEscape } from "@/lib/posts";
import { asLocale, languageAlternates, pageMetadata } from "@/lib/seo";

describe("textes traduisibles", () => {
  const value = { fr: "Bonjour", en: "Hello", mg: "" };

  it("ignore les langues vides et les valeurs invalides", () => {
    expect(localizedEntries(value)).toEqual([["fr", "Bonjour"], ["en", "Hello"]]);
    expect(localizedEntries(null)).toEqual([]);
    expect(localizedEntries(["fr"])).toEqual([]);
    expect(localizedEntries({ de: "Hallo", fr: 3 })).toEqual([]);
    expect(availableLocales(value)).toEqual(["fr", "en"]);
  });

  it("choisit la langue demandée", () => {
    expect(pickLocalized(value, "en")).toEqual({ text: "Hello", lang: "en" });
  });

  it("se replie sur le français, avec la langue réellement utilisée", () => {
    expect(pickLocalized(value, "mg")).toEqual({ text: "Bonjour", lang: "fr" });
  });

  it("se replie sur la première langue disponible sans français", () => {
    expect(pickLocalized({ en: "Hello" }, "mg")).toEqual({ text: "Hello", lang: "en" });
    expect(pickLocalized({}, "fr")).toBeNull();
  });

  it("échappe le XML du flux RSS", () => {
    expect(xmlEscape(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;",
    );
  });
});

describe("métadonnées SEO", () => {
  it("génère hreflang pour chaque langue et x-default en français", () => {
    expect(languageAlternates("/faq")).toEqual({
      fr: "/fr/faq",
      en: "/en/faq",
      mg: "/mg/faq",
      "x-default": "/fr/faq",
    });
  });

  it("n'annonce que les langues disponibles", () => {
    expect(languageAlternates("/ressources/a", ["en", "mg"])).toEqual({
      en: "/en/ressources/a",
      mg: "/mg/ressources/a",
    });
  });

  it("renvoie le français pour une langue inconnue", () => {
    expect(asLocale("mg")).toBe("mg");
    expect(asLocale("zz")).toBe("fr");
  });

  it("construit canonical et Open Graph par langue", () => {
    const m = pageMetadata({ locale: "mg", path: "/methode", title: "T", description: "D" });
    expect(m.alternates?.canonical).toBe("/mg/methode");
    expect(m.openGraph).toMatchObject({ locale: "mg_MG", url: "/mg/methode" });
    expect(pageMetadata({ locale: "fr", path: "", noindex: true }).robots).toEqual({ index: false, follow: false });
  });
});
