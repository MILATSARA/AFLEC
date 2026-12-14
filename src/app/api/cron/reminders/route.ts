import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sendDueDigest, sendInvoiceReminders } from "@/lib/payments/server/reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Tâche planifiée (rappels de factures et récapitulatif des échéances). Protégée par CRON_SECRET : Vercel Cron
 * l'envoie en en-tête Authorization. Idempotente : relancée, elle n'écrit pas deux fois la même relance.
 * Aucune planification n'est déclarée dans vercel.json tant que le propriétaire ne l'a pas décidé.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!authorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const reminders = await sendInvoiceReminders();
  const digest = await sendDueDigest();
  return NextResponse.json({ reminders, digest }, { headers: { "Cache-Control": "no-store" } });
}
