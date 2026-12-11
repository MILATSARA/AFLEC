import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ContractDocument, InvoiceDocument, QuoteDocument, renderPdf } from "@/lib/pdf/documents";
import { composeContractBody } from "@/lib/commercial/contract-body";
import { translator } from "@/lib/i18n-server";
import { isReservedAddress } from "@/lib/resend/guard";

const client = { name: "Aina Rakoto", organisation: "Coopérative Sambirano", email: "aina@exemple.org", country: "Madagascar" };
const items = [
  { label: "Diagnostic Data", qty: 1, unitCents: 50_000_000, lineCents: 50_000_000, lotNo: 1, deliveryDays: 5 },
  { label: "Tableau de bord", qty: 2, unitCents: 150_000_000, lineCents: 300_000_000, lotNo: 2, deliveryDays: 5 },
];

describe("PDF : devis, contrat, facture en fr, en et mg", () => {
  for (const locale of ["fr", "en", "mg"] as const) {
    it(`génère les trois documents en ${locale}`, async () => {
      const quote = await renderPdf(
        createElement(QuoteDocument, {
          d: {
            locale, number: "DEV-2026-0001", createdAt: "2026-12-10T08:00:00Z", validUntil: "2026-12-25", draft: true,
            client, currency: "MGA", lines: items, totalCents: 350_000_000, depositPercent: 50, depositCents: 175_000_000, notes: "Remarque test",
          },
        }),
      );
      const body = composeContractBody({ locale, reference: "DEV-2026-0001", currency: "MGA", client: { ...client, organisation: client.organisation, country: client.country }, items, totalCents: 350_000_000, depositPercent: 50 });
      const contract = await renderPdf(
        createElement(ContractDocument, {
          d: { locale, body, contentHash: "a".repeat(64), signed: { name: "Aina Rakoto", at: "2026-12-11T09:00:00Z", contentHash: "a".repeat(64), signatureHash: "b".repeat(64) } },
        }),
      );
      const invoice = await renderPdf(
        createElement(InvoiceDocument, {
          d: {
            locale, number: "FAC-2026-0001", kind: "acompte", issuedAt: "2026-12-11T09:00:00Z", dueDate: "2026-12-11", paidAt: null, cancelled: false,
            client, currency: "MGA", lines: [{ label: "Acompte 50 %", qty: 1, unitCents: 175_000_000, lineCents: 175_000_000 }], totalCents: 175_000_000, reference: "DEV-2026-0001",
          },
        }),
      );
      // PDF_OUT=<dossier> : écrit les fichiers pour les relire à l'œil.
      if (process.env.PDF_OUT) {
        writeFileSync(`${process.env.PDF_OUT}/devis-${locale}.pdf`, quote);
        writeFileSync(`${process.env.PDF_OUT}/contrat-${locale}.pdf`, contract);
        writeFileSync(`${process.env.PDF_OUT}/facture-${locale}.pdf`, invoice);
      }
      for (const pdf of [quote, contract, invoice]) {
        expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
        expect(pdf.length).toBeGreaterThan(5_000);
      }
    }, 30_000);
  }

  it("le contrat contient les clauses et reste fidèle à la règle des 5 jours", () => {
    const body = composeContractBody({ locale: "fr", reference: "CMD-2026-0001", currency: "MGA", client, items, totalCents: 350_000_000, depositPercent: 40 });
    expect(body.clauses).toHaveLength(8);
    expect(body.clauses[2].text).toContain("5 jours calendaires");
    expect(body.clauses[1].text).toContain("40 %");
    expect(body.clauses.some((c) => c.text.includes("TODO_CONTENU"))).toBe(true);
    expect(body.version).toContain("TODO_CONTENU");
  });
});

describe("traducteur serveur", () => {
  it("remplace les variables, retombe sur le français, puis sur la clé", () => {
    expect(translator("en", "docs.common")("page", { n: 2, total: 5 })).toBe("Page 2 of 5");
    expect(translator("xx", "docs.common")("draft")).toBe("BROUILLON");
    expect(translator("fr", "docs.common")("inexistante")).toBe("docs.common.inexistante");
  });
});

describe("adresses réservées aux tests", () => {
  it("ne livre jamais à une adresse non livrable", () => {
    for (const a of ["x@example.test", "x@exemple.invalid", "x@example.com", "x@sub.example.org", "x@localhost"]) {
      expect(isReservedAddress(a)).toBe(true);
    }
    for (const a of ["x@gmail.com", "x@aflec.mg", "pas-une-adresse", ""]) {
      expect(isReservedAddress(a)).toBe(false);
    }
  });
});
