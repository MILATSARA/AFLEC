import { z } from "zod";
import { orderClientSchema } from "@/lib/commercial/order";

/**
 * Version des conditions de l'abonnement acceptées à la souscription. Le texte détaillé est un brouillon à faire
 * valider juridiquement (même statut que les CGV) : c'est pourquoi la souscription en ligne reste fermée tant que
 * le propriétaire ne l'a pas décidé (site_settings.subscriptionEnabled).
 */
export const ABO_TERMS_VERSION = "abo-1";

export const subscribeSchema = z.object({
  client: orderClientSchema.extend({ organisation: z.string().trim().max(160).default("") }),
  planCode: z.string().regex(/^[a-z0-9-]{2,40}$/, "plan_invalid"),
  locale: z.enum(["fr", "en", "mg"]),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "key_invalid"),
  acceptTerms: z.literal(true, "terms_required"),
  signerName: z.string().trim().min(2, "name_required").max(120),
});
export type SubscribeInput = z.infer<typeof subscribeSchema>;

/** Lien public de suivi d'un abonnement (jeton aléatoire, seule l'empreinte est stockée). */
export function subscriptionUrl(base: string, locale: string, token: string): string {
  return `${base.replace(/\/$/, "")}/${locale}/abonnement/suivi/${encodeURIComponent(token)}`;
}

/** Formule modifiable dans l'administration : prix en Ariary entiers, durée fixée parmi trois valeurs. */
export const planAdminSchema = z.object({
  name: z.object({ fr: z.string().trim().min(2).max(120), en: z.string().trim().max(120), mg: z.string().trim().max(120) }),
  description: z.object({ fr: z.string().trim().max(500), en: z.string().trim().max(500), mg: z.string().trim().max(500) }),
  included: z.object({
    fr: z.array(z.string().trim().min(1).max(200)).max(12),
    en: z.array(z.string().trim().min(1).max(200)).max(12),
    mg: z.array(z.string().trim().min(1).max(200)).max(12),
  }),
  priceMga: z.number().int().min(0).max(100_000_000),
  priceEurCents: z.number().int().min(0).max(100_000_000).nullable(),
  interval: z.enum(["mois", "trimestre", "an"]),
  active: z.boolean(),
});
export type PlanAdminInput = z.infer<typeof planAdminSchema>;
