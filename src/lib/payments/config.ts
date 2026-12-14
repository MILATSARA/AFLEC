import { z } from "zod";

/**
 * Fournisseurs de paiement. Seuls `manual_mobile_money` et `bank_transfer` sont opérationnels : ils reposent sur
 * une validation humaine. Les autres sont des squelettes désactivés tant que les comptes marchands n'existent pas.
 */
export const PROVIDER_IDS = [
  "manual_mobile_money",
  "bank_transfer",
  "mvola_api",
  "orange_money_web",
  "card_international",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === "string" && (PROVIDER_IDS as readonly string[]).includes(v);
}

export const MOBILE_OPERATORS = ["mvola", "orange_money", "airtel_money"] as const;
export type MobileOperator = (typeof MOBILE_OPERATORS)[number];

export const OPERATOR_LABELS: Record<MobileOperator, string> = {
  mvola: "MVola",
  orange_money: "Orange Money",
  airtel_money: "Airtel Money",
};

export type ProviderFlags = Record<ProviderId, boolean>;

export const DEFAULT_PROVIDER_FLAGS: ProviderFlags = {
  manual_mobile_money: true,
  bank_transfer: false,
  mvola_api: false,
  orange_money_web: false,
  card_international: false,
};

export function parseProviderFlags(value: unknown): ProviderFlags {
  const out = { ...DEFAULT_PROVIDER_FLAGS };
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const id of PROVIDER_IDS) {
      const v = (value as Record<string, unknown>)[id];
      if (typeof v === "boolean") out[id] = v;
    }
  }
  return out;
}

export interface MobileMoneyAccount {
  operator: MobileOperator;
  number: string;
  holder: string;
}

const accountSchema = z.object({
  operator: z.enum(MOBILE_OPERATORS),
  number: z.string().trim().min(3).max(40),
  holder: z.string().trim().min(1).max(120),
});

export function parseMobileMoneyAccounts(value: unknown): MobileMoneyAccount[] {
  if (!Array.isArray(value)) return [];
  const out: MobileMoneyAccount[] = [];
  for (const item of value) {
    const r = accountSchema.safeParse(item);
    if (r.success) out.push(r.data);
  }
  return out;
}

export interface BankDetails {
  bankName: string;
  accountHolder: string;
  iban: string;
  bic: string;
  accountNumber: string;
}

const bankField = z.string().trim().max(120).default("");
const bankSchema = z.object({
  bankName: bankField,
  accountHolder: bankField,
  iban: bankField,
  bic: bankField,
  accountNumber: bankField,
});

/** Coordonnées bancaires utilisables : un titulaire et au moins un numéro de compte ou un IBAN. */
export function parseBankDetails(value: unknown): BankDetails | null {
  const r = bankSchema.safeParse(value ?? {});
  if (!r.success) return null;
  const b = r.data;
  return b.accountHolder && (b.iban || b.accountNumber) ? b : null;
}

export interface PaymentSettings {
  providers: ProviderFlags;
  mobileMoney: MobileMoneyAccount[];
  bank: BankDetails | null;
  /** Mode prévisualisation : aucun e-mail n'est envoyé, chaque envoi est seulement journalisé. */
  emailPreview: boolean;
}

export const defaultPaymentSettings: PaymentSettings = {
  providers: DEFAULT_PROVIDER_FLAGS,
  mobileMoney: [],
  bank: null,
  emailPreview: false,
};

export function parsePaymentSettings(rows: { key: string; value: unknown }[]): PaymentSettings {
  const out: PaymentSettings = { ...defaultPaymentSettings };
  for (const { key, value } of rows) {
    if (key === "payment_providers") out.providers = parseProviderFlags(value);
    if (key === "mobileMoneyAccounts") out.mobileMoney = parseMobileMoneyAccounts(value);
    if (key === "bankDetails") out.bank = parseBankDetails(value);
    if (key === "emailPreview" && typeof value === "boolean") out.emailPreview = value;
  }
  return out;
}

/** Moyens réellement proposables : un moyen manuel exige que ses coordonnées soient saisies. */
export function availableMethods(s: PaymentSettings): { mobileMoney: boolean; bank: boolean } {
  return {
    mobileMoney: s.providers.manual_mobile_money && s.mobileMoney.length > 0,
    bank: s.providers.bank_transfer && s.bank !== null,
  };
}
