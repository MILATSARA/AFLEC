import { describe, expect, it } from "vitest";
import { defaultSettings, parseSettings } from "@/lib/settings";
import { formatDate, formatEur, formatPrice } from "@/lib/format";

describe("parseSettings", () => {
  it("lit les valeurs valides", () => {
    expect(
      parseSettings([
        { key: "showPrices", value: false },
        { key: "showEur", value: true },
        { key: "eurRate", value: 4800 },
      ]),
    ).toEqual({ ...defaultSettings, showPrices: false, showEur: true, eurRate: 4800 });
  });

  it("ignore les valeurs invalides et garde les défauts", () => {
    const s = parseSettings([
      { key: "showPrices", value: "oui" },
      { key: "eurRate", value: -5 },
      { key: "inconnu", value: 1 },
    ]);
    expect(s).toEqual(defaultSettings);
    expect(parseSettings([{ key: "eurRate", value: null }]).eurRate).toBeNull();
    expect(parseSettings([{ key: "eurRate", value: Infinity }]).eurRate).toBeNull();
  });

  it("lit l'ouverture de la commande et l'acompte, en refusant les valeurs hors limites", () => {
    const s = parseSettings([
      { key: "orderingEnabled", value: true },
      { key: "depositPercent", value: 30 },
    ]);
    expect(s.orderingEnabled).toBe(true);
    expect(s.depositPercent).toBe(30);
    expect(parseSettings([{ key: "depositPercent", value: 120 }]).depositPercent).toBe(50);
    expect(parseSettings([{ key: "depositPercent", value: 12.5 }]).depositPercent).toBe(50);
    expect(parseSettings([{ key: "orderingEnabled", value: "oui" }]).orderingEnabled).toBe(false);
    expect(defaultSettings.orderingEnabled).toBe(false);
  });

  it("renvoie les défauts sans ligne", () => {
    expect(parseSettings([])).toEqual(defaultSettings);
  });
});

describe("formats", () => {
  it("affiche les montants en Ariary selon la langue", () => {
    for (const l of ["fr", "en", "mg"]) {
      const text = formatPrice(1_500_000, l).replace(/\s/g, "");
      expect(text).toMatch(/^1.?500.?000Ar$/);
    }
  });

  it("convertit en euros seulement avec un taux valide saisi", () => {
    expect(formatEur(4_800_000, null, "fr")).toBeNull();
    expect(formatEur(4_800_000, 0, "fr")).toBeNull();
    expect(formatEur(4_800_000, -1, "fr")).toBeNull();
    expect(formatEur(4_800_000, 4800, "fr")?.replace(/\s/g, "")).toBe("1000€");
  });

  it("formate les dates dans chaque langue sans erreur", () => {
    for (const l of ["fr", "en", "mg", "zz"]) {
      expect(formatDate("2026-01-15T10:00:00Z", l)).toMatch(/2026/);
    }
  });
});
