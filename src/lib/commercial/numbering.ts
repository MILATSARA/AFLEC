import { madagascarDate } from "./clock";

export const DOC_PREFIX = { quote: "DEV", invoice: "FAC", order: "CMD" } as const;
export type DocKind = keyof typeof DOC_PREFIX;

/** Même format que la fonction SQL next_doc_number : DEV-2026-0001. */
export function formatDocNumber(kind: DocKind, year: number, n: number): string {
  if (!Number.isInteger(n) || n < 1) throw new RangeError("rang de document invalide");
  return `${DOC_PREFIX[kind]}-${year}-${String(n).padStart(4, "0")}`;
}

export function parseDocNumber(value: string): { kind: DocKind; year: number; n: number } | null {
  const m = /^(DEV|FAC|CMD)-(\d{4})-(\d{4,})$/.exec(value);
  if (!m) return null;
  const kind = (Object.keys(DOC_PREFIX) as DocKind[]).find((k) => DOC_PREFIX[k] === m[1]);
  return kind ? { kind, year: Number(m[2]), n: Number(m[3]) } : null;
}

/** Année de numérotation : celle de Madagascar, pas celle du serveur. */
export function docYear(now: Date): number {
  return Number(madagascarDate(now).slice(0, 4));
}

/** Vrai si les numéros d'une année se suivent de 1 à N sans trou ni doublon. */
export function isGapless(numbers: string[]): boolean {
  const parsed = numbers.map(parseDocNumber);
  if (parsed.some((p) => !p)) return false;
  const ranks = (parsed as { n: number }[]).map((p) => p.n).sort((a, b) => a - b);
  return ranks.every((n, i) => n === i + 1);
}
