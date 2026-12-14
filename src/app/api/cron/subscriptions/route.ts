import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runSubscriptionBilling } from "@/lib/subscriptions/server/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Facturation récurrente de l'abonnement AFLEC Suivi (Vercel Cron, une fois par jour). Protégée par CRON_SECRET,
 * envoyé par Vercel en en-tête Authorization. Idempotente : relancée, elle n'émet pas deux fois la même facture,
 * n'applique pas deux fois la même transition et n'écrit pas deux fois le même e-mail.
 * Aucune planification n'est déclarée dans vercel.json tant que le propriétaire ne l'a pas décidé.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!authorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const summary = await runSubscriptionBilling();
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
