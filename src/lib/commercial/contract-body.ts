import { DELIVERY_MAX_DAYS } from "@/config/site";
import { translator } from "@/lib/i18n-server";
import { buildContractBody, type ContractBody, type ContractItem } from "./contract";
import { depositCents, type Currency } from "./money";

export interface ComposeInput {
  locale: string;
  /** Numéro du devis ou de la commande. */
  reference: string;
  currency: Currency;
  client: ContractBody["client"];
  items: ContractItem[];
  totalCents: number;
  depositPercent: number;
}

const CLAUSES = ["object", "price", "delay", "duties", "ip", "confidentiality", "liability", "law"] as const;

/**
 * Compose le contenu du contrat dans la langue du signataire à partir du gabarit versionné.
 * Le résultat est figé dans contracts.body_snapshot : ensuite, plus aucune recomposition.
 */
export function composeContractBody(input: ComposeInput): ContractBody {
  const t = translator(input.locale, "docs.clauses");
  const clauses = CLAUSES.map((k) => ({
    title: t(`${k}.title`),
    text: t(`${k}.text`, { percent: input.depositPercent, days: DELIVERY_MAX_DAYS }),
  }));
  return buildContractBody({
    locale: input.locale,
    reference: input.reference,
    currency: input.currency,
    client: input.client,
    items: input.items,
    totalCents: input.totalCents,
    depositPercent: input.depositPercent,
    depositCents: depositCents(input.totalCents, input.depositPercent),
    clauses,
    electronicNotice: translator(input.locale, "docs")("electronicNotice"),
  });
}
