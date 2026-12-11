import { DELIVERY_MAX_DAYS } from "@/config/site";
import type { Currency } from "./money";

/**
 * Version du gabarit de contrat. Tant que le gabarit n'est pas validé par un juriste, il porte
 * le suffixe TODO_CONTENU : il figure dans chaque contrat signé et dans l'audit.
 */
export const TERMS_VERSION = "gabarit-2026-12-TODO_CONTENU";

export interface ContractClause {
  title: string;
  text: string;
}

export interface ContractItem {
  label: string;
  qty: number;
  unitCents: number;
  lineCents: number;
  lotNo: number;
  deliveryDays: number;
}

/** Contenu figé dans contracts.body_snapshot (jsonb) au moment de l'acceptation. */
export interface ContractBody {
  version: string;
  locale: string;
  reference: string;
  currency: Currency;
  client: { name: string; organisation: string; email: string; country: string };
  items: ContractItem[];
  totalCents: number;
  depositPercent: number;
  depositCents: number;
  deliveryMaxDays: number;
  clauses: ContractClause[];
  electronicNotice: string;
}

export interface BuildContractInput {
  locale: string;
  reference: string;
  currency: Currency;
  client: ContractBody["client"];
  items: ContractItem[];
  totalCents: number;
  depositPercent: number;
  depositCents: number;
  clauses: ContractClause[];
  electronicNotice: string;
}

export function buildContractBody(input: BuildContractInput): ContractBody {
  if (input.items.length === 0) throw new Error("contrat sans ligne");
  for (const i of input.items) {
    if (i.deliveryDays < 1 || i.deliveryDays > DELIVERY_MAX_DAYS) {
      throw new RangeError(`délai hors limite sur le lot ${i.lotNo}`);
    }
  }
  return { version: TERMS_VERSION, deliveryMaxDays: DELIVERY_MAX_DAYS, ...input };
}

/** Texte du contrat prêt à être relu (stable, utilisé par la page de signature et le PDF). */
export function contractPlainText(body: ContractBody): string {
  return [
    body.reference,
    ...body.clauses.map((c) => `${c.title}\n${c.text}`),
    body.electronicNotice,
  ].join("\n\n");
}

/** Le signataire doit saisir son nom et cocher la case : sans les deux, pas de signature. */
export function canSign(input: { signerName: string; accepted: boolean }): boolean {
  return input.accepted === true && input.signerName.trim().length >= 2;
}
