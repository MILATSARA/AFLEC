"use server";

import { redirect } from "next/navigation";
import { isLocale, routing } from "@/i18n/routing";
import { filledTooFast } from "@/lib/rate-limit";
import { submitOrder } from "@/lib/commercial/server/orders";
import { submitProductOrder } from "@/lib/shop/server/product-orders";
import { requestIpHash } from "@/lib/commercial/server/request";

export interface OrderState {
  status: "idle" | "error";
  /** Erreurs par champ : valeurs = clés de order.errors.*. */
  errors?: Record<string, string>;
  /** Erreur générale : clé de order.errors.*. */
  code?: string;
  /** Valeurs saisies, renvoyées pour que le formulaire ne soit jamais vidé par une erreur. */
  values?: Record<string, string>;
  acceptTerms?: boolean;
}

/**
 * Validation de la commande : le serveur ne croit ni les prix ni les délais du navigateur ;
 * il recalcule le panier et compare avec le total affiché.
 */
/** Commande de produits numériques seuls : mêmes garde-fous, sans cadrage ni contrat. */
export async function submitProductOrderAction(_prev: OrderState, formData: FormData): Promise<OrderState> {
  const rawLocale = String(formData.get("locale") ?? "");
  const locale = isLocale(rawLocale) ? rawLocale : routing.defaultLocale;
  if (String(formData.get("website") ?? "") !== "") return { status: "error", code: "generic" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic" };

  const text = (k: string) => String(formData.get(k) ?? "");
  const values = Object.fromEntries(["name", "email", "phone", "country", "signerName"].map((k) => [k, text(k)]));
  const acceptTerms = formData.get("acceptTerms") === "on";
  const result = await submitProductOrder(
    {
      client: { name: text("name"), email: text("email"), phone: text("phone"), country: text("country") },
      locale,
      idempotencyKey: text("idempotencyKey"),
      acceptTerms,
      signerName: text("signerName"),
    },
    { ipHash: await requestIpHash(), expectedTotalCents: Number(formData.get("expectedTotal")) },
  );

  if (result.ok) redirect(`/${locale}/commande/${encodeURIComponent(result.token)}`);
  if (result.code === "invalid") {
    const errors: Record<string, string> = {};
    for (const [path, msg] of Object.entries(result.errors)) errors[path.split(".").pop() ?? path] = msg;
    return { status: "error", errors, values, acceptTerms };
  }
  return { status: "error", code: result.code, values, acceptTerms };
}

export async function submitOrderAction(_prev: OrderState, formData: FormData): Promise<OrderState> {
  const rawLocale = String(formData.get("locale") ?? "");
  const locale = isLocale(rawLocale) ? rawLocale : routing.defaultLocale;

  // Robot : champ piège rempli, ou formulaire envoyé trop vite.
  if (String(formData.get("website") ?? "") !== "") return { status: "error", code: "generic" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic" };

  const text = (k: string) => String(formData.get(k) ?? "");
  const fields = ["name", "email", "phone", "country", "organisation", "sector", "goal", "dataDescription", "dataLink", "signerName"];
  const values = Object.fromEntries(fields.map((k) => [k, text(k)]));
  const acceptTerms = formData.get("acceptTerms") === "on";
  const result = await submitOrder(
    {
      client: { name: text("name"), email: text("email"), phone: text("phone"), country: text("country") },
      brief: {
        organisation: text("organisation"),
        sector: text("sector"),
        goal: text("goal"),
        dataDescription: text("dataDescription"),
        dataLink: text("dataLink"),
      },
      locale,
      idempotencyKey: text("idempotencyKey"),
      acceptTerms: formData.get("acceptTerms") === "on",
      signerName: text("signerName"),
    },
    { ipHash: await requestIpHash(), expectedTotalCents: Number(formData.get("expectedTotal")) },
  );

  if (result.ok) redirect(`/${locale}/commande/${encodeURIComponent(result.token)}`);
  if (result.code === "invalid") {
    // Les clés d'erreur sont celles de zod (ex. goal_short) ; le champ est le dernier segment du chemin.
    const errors: Record<string, string> = {};
    for (const [path, msg] of Object.entries(result.errors)) errors[path.split(".").pop() ?? path] = msg;
    return { status: "error", errors, values, acceptTerms };
  }
  return { status: "error", code: result.code, values, acceptTerms };
}
