"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { confirmToken, requestSubscription, unsubscribeSigned } from "@/lib/newsletter-db";
import { filledTooFast, hashIp } from "@/lib/rate-limit";

export interface NewsletterState {
  status: "idle" | "ok" | "error";
  code?: "email" | "consent" | "rate" | "generic";
}

export interface ActionResult {
  status: "idle" | "ok" | "invalid";
}

const subscribeSchema = z.object({
  email: z.string().trim().max(200).pipe(z.email("email")),
  consent: z.literal(true, { error: "consent" }),
  locale: z.enum(["fr", "en", "mg"]),
});

export async function subscribe(_prev: NewsletterState, formData: FormData): Promise<NewsletterState> {
  // Honeypot : on feint le succès pour ne rien apprendre aux robots.
  if (String(formData.get("website") ?? "") !== "") return { status: "ok" };
  if (filledTooFast(Number(formData.get("startedAt")), Date.now())) return { status: "error", code: "generic" };

  const parsed = subscribeSchema.safeParse({
    email: formData.get("email"),
    consent: formData.get("consent") === "on",
    locale: formData.get("locale"),
  });
  if (!parsed.success) {
    const first = String(parsed.error.issues[0]?.message ?? "");
    return { status: "error", code: first === "consent" ? "consent" : "email" };
  }

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const result = await requestSubscription(
    parsed.data.email,
    parsed.data.locale,
    hashIp(ip, process.env.IP_HASH_SALT ?? ""),
  );
  if (result === "ok") return { status: "ok" };
  return { status: "error", code: result === "rate" ? "rate" : "generic" };
}

/** Le jeton arrive dans un champ caché de la page de confirmation (un clic explicite est exigé). */
export async function confirmSubscription(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const ok = await confirmToken(String(formData.get("token") ?? ""));
  return { status: ok ? "ok" : "invalid" };
}

export async function unsubscribe(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const ok = await unsubscribeSigned(String(formData.get("id") ?? ""), String(formData.get("sig") ?? ""));
  return { status: ok ? "ok" : "invalid" };
}
