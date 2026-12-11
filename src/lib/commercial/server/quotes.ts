import "server-only";
import { after } from "next/server";
import { site } from "@/config/site";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { makeToken } from "@/lib/newsletter";
import { formatDate } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { sendMail } from "@/lib/resend/send";
import { isReservedAddress } from "@/lib/resend/guard";
import { contractSignedMail, internalMail, quoteAcceptedMail, quoteSentMail } from "@/lib/resend/templates-commercial";
import { pickLabel } from "@/lib/i18n-server";
import { composeContractBody } from "../contract-body";
import { canSign, type ContractItem } from "../contract";
import { formatMoney, depositCents, lineTotal, toMinor } from "../money";
import {
  canAcceptQuote,
  defaultValidUntil,
  effectiveQuoteStatus,
  quoteUrl,
  validateDraft,
  type DraftIssue,
  type QuoteDraft,
  type QuoteStatus,
} from "../quote";
import { madagascarDate } from "../clock";
import { findQuoteByToken, getQuoteBundle, toCurrency, toLocale, type QuoteBundle } from "./data";
import { getDocument } from "./documents";

type Fail<T extends string = string> = { ok: false; code: T };

export async function audit(actor: string, action: string, entity: string, entityId: string, meta: NonNullable<Json> = {}) {
  const db = createAdminClient();
  await db.from("audit_log").insert({ actor, action, entity, entity_id: entityId, meta });
}

function notifyOwner(subject: string, lines: string[], related?: string, path?: string) {
  const to = process.env.LEAD_NOTIFY_TO;
  if (!to || (related && isReservedAddress(related))) return Promise.resolve(true);
  return sendMail(to, internalMail(subject, lines, path ? `${site.url}${path}` : undefined));
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export async function upsertClient(c: QuoteDraft["client"]): Promise<string> {
  const db = createAdminClient();
  const email = c.email.toLowerCase();
  const { data: existing } = await db.from("clients").select("*").eq("email", email).maybeSingle();
  if (existing) {
    const patch: { organisation?: string; phone?: string; country?: string } = {};
    if (!existing.organisation && c.organisation) patch.organisation = c.organisation;
    if (!existing.phone && c.phone) patch.phone = c.phone;
    if (!existing.country && c.country) patch.country = c.country;
    if (Object.keys(patch).length) await db.from("clients").update(patch).eq("id", existing.id);
    return existing.id;
  }
  const { data, error } = await db
    .from("clients")
    .insert({
      name: c.name,
      email,
      organisation: c.organisation || null,
      phone: c.phone || null,
      country: c.country || null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error("client non créé");
  return data.id;
}

// ---------------------------------------------------------------------------
// Devis : côté administration
// ---------------------------------------------------------------------------

function itemRows(quoteId: string, draft: QuoteDraft) {
  return draft.items.map((i, position) => ({
    quote_id: quoteId,
    label: Object.fromEntries(Object.entries(i.label).filter(([, v]) => v)) as NonNullable<Json>,
    qty: i.qty,
    unit_price_cents: toMinor(i.unitPrice),
    lot_no: i.lotNo,
    delivery_days: i.deliveryDays,
    position,
  }));
}

export type SaveResult = { ok: true; id: string } | { ok: false; issues: DraftIssue[] };

/** Crée (sans id) ou met à jour (avec id) un brouillon de devis. Un devis envoyé n'est plus modifiable. */
export async function saveQuoteDraft(input: unknown, actor: string, id?: string): Promise<SaveResult> {
  const v = validateDraft(input);
  if (!v.ok) return v;
  const draft = v.data;
  const db = createAdminClient();
  const clientId = await upsertClient(draft.client);
  const base = {
    client_id: clientId,
    lead_id: draft.leadId ?? null,
    currency: draft.currency,
    locale: draft.locale,
    valid_until: draft.validUntil ?? null,
    notes: { text: draft.notes } as NonNullable<Json>,
    total_cents: v.totalCents,
  };

  if (!id) {
    const { data, error } = await db.from("quotes").insert({ ...base, status: "brouillon" }).select("id").single();
    if (error || !data) return { ok: false, issues: ["invalid"] };
    const { error: e2 } = await db.from("quote_items").insert(itemRows(data.id, draft));
    if (e2) {
      await db.from("quotes").delete().eq("id", data.id);
      return { ok: false, issues: ["invalid"] };
    }
    await audit(actor, "create", "quotes", data.id);
    return { ok: true, id: data.id };
  }

  const { data: current } = await db.from("quotes").select("status").eq("id", id).maybeSingle();
  if (!current || current.status !== "brouillon") return { ok: false, issues: ["invalid"] };
  await db.from("quote_items").delete().eq("quote_id", id);
  const { error: e3 } = await db.from("quote_items").insert(itemRows(id, draft));
  if (e3) return { ok: false, issues: ["invalid"] };
  const { error: e4 } = await db.from("quotes").update(base).eq("id", id).eq("status", "brouillon");
  if (e4) return { ok: false, issues: ["invalid"] };
  await audit(actor, "update", "quotes", id);
  return { ok: true, id };
}

export type SendResult =
  | { ok: true; url: string; mailed: boolean }
  | Fail<"not_found" | "not_sendable" | "validity_in_past" | "empty">;

async function mailQuote(b: QuoteBundle, token: string): Promise<{ url: string; mailed: boolean }> {
  const locale = toLocale(b.quote.locale);
  const url = quoteUrl(site.url, locale, token);
  const mailed = await sendMail(
    b.client.email,
    quoteSentMail(locale, {
      name: b.client.name,
      number: b.quote.number,
      url,
      validUntil: b.quote.valid_until ? formatDate(b.quote.valid_until, locale) : null,
      total: formatMoney(b.quote.total_cents, toCurrency(b.quote.currency), locale),
    }),
  );
  return { url, mailed };
}

/**
 * Envoie un devis : jeton aléatoire (seule l'empreinte est stockée), passage au statut « envoyé »,
 * e-mail au client. Le lien n'est montré qu'une fois à l'administrateur.
 */
export async function sendQuote(id: string, actor: string): Promise<SendResult> {
  const b = await getQuoteBundle(id);
  if (!b) return { ok: false, code: "not_found" };
  if (b.quote.status !== "brouillon") return { ok: false, code: "not_sendable" };
  if (b.items.length === 0 || b.quote.total_cents <= 0) return { ok: false, code: "empty" };
  const validUntil = b.quote.valid_until ?? defaultValidUntil();
  if (validUntil < madagascarDate(new Date())) return { ok: false, code: "validity_in_past" };

  const { token, hash } = makeToken();
  const db = createAdminClient();
  const { data: updated } = await db
    .from("quotes")
    .update({ status: "envoye", sent_at: new Date().toISOString(), valid_until: validUntil, public_token_hash: hash })
    .eq("id", id)
    .eq("status", "brouillon")
    .select("*")
    .maybeSingle();
  if (!updated) return { ok: false, code: "not_sendable" };
  if (b.quote.lead_id) {
    await db.from("leads").update({ status: "devis_envoye" }).eq("id", b.quote.lead_id).in("status", ["nouveau", "contacte"]);
  }
  await audit(actor, "send", "quotes", id);
  const sent = await mailQuote({ ...b, quote: updated }, token);
  await getDocument("devis", id).catch(() => null);
  return { ok: true, ...sent };
}

/** Nouveau lien pour un devis déjà envoyé (l'ancien cesse de fonctionner) et nouvel e-mail. */
export async function resendQuote(id: string, actor: string): Promise<SendResult> {
  const b = await getQuoteBundle(id);
  if (!b) return { ok: false, code: "not_found" };
  if (effectiveQuoteStatus(b.quote.status as QuoteStatus, b.quote.valid_until) !== "envoye") return { ok: false, code: "not_sendable" };
  const { token, hash } = makeToken();
  const db = createAdminClient();
  const { error } = await db.from("quotes").update({ public_token_hash: hash }).eq("id", id).eq("status", "envoye");
  if (error) return { ok: false, code: "not_sendable" };
  await audit(actor, "resend", "quotes", id);
  const sent = await mailQuote(b, token);
  return { ok: true, ...sent };
}

// ---------------------------------------------------------------------------
// Devis : côté client (lien à jeton)
// ---------------------------------------------------------------------------

export type AcceptResult = { ok: true } | Fail<"invalid" | "expired" | "closed" | "error">;

function contractItems(b: QuoteBundle, locale: string): ContractItem[] {
  return b.items.map((i) => ({
    label: pickLabel(i.label, locale),
    qty: Number(i.qty),
    unitCents: i.unit_price_cents,
    lineCents: lineTotal(Number(i.qty), i.unit_price_cents),
    lotNo: i.lot_no,
    deliveryDays: i.delivery_days,
  }));
}

export async function acceptQuoteByToken(token: string): Promise<AcceptResult> {
  const b = await findQuoteByToken(token);
  if (!b) return { ok: false, code: "invalid" };
  if (b.quote.status === "accepte") return { ok: true };
  if (b.quote.status === "refuse") return { ok: false, code: "closed" };
  if (!canAcceptQuote(b.quote.status as QuoteStatus, b.quote.valid_until)) return { ok: false, code: "expired" };

  const locale = toLocale(b.quote.locale);
  const { depositPercent } = await getSettings();
  try {
    const body = composeContractBody({
      locale,
      reference: b.quote.number,
      currency: toCurrency(b.quote.currency),
      client: {
        name: b.client.name,
        organisation: b.client.organisation ?? "",
        email: b.client.email,
        country: b.client.country ?? "",
      },
      items: contractItems(b, locale),
      totalCents: b.quote.total_cents,
      depositPercent,
    });
    const db = createAdminClient();
    const { error } = await db.rpc("accept_quote", {
      p_quote_id: b.quote.id,
      p_terms_version: body.version,
      p_body: body as unknown as Json,
      p_deposit_percent: depositPercent,
      p_actor: `client:${b.client.email}`,
    });
    if (error) return { ok: false, code: error.message.includes("expiré") ? "expired" : "error" };
  } catch {
    return { ok: false, code: "error" };
  }

  // Effets secondaires après la réponse : le client n'attend ni l'e-mail ni la notification.
  after(async () => {
    await sendMail(b.client.email, quoteAcceptedMail(locale, { name: b.client.name, number: b.quote.number, url: `${quoteUrl(site.url, locale, token)}/contrat` }));
    await notifyOwner(
      `Devis ${b.quote.number} accepté`,
      [`${b.client.name} (${b.client.email}) a accepté le devis ${b.quote.number}.`, "Le contrat attend sa signature."],
      b.client.email,
      `/admin/devis/${b.quote.id}`,
    );
  });
  return { ok: true };
}

export async function refuseQuoteByToken(token: string, reason: string): Promise<AcceptResult> {
  const b = await findQuoteByToken(token);
  if (!b) return { ok: false, code: "invalid" };
  if (b.quote.status === "refuse") return { ok: true };
  if (!canAcceptQuote(b.quote.status as QuoteStatus, b.quote.valid_until)) return { ok: false, code: "closed" };
  const db = createAdminClient();
  const { data } = await db
    .from("quotes")
    .update({ status: "refuse", refused_at: new Date().toISOString(), refusal_reason: reason.trim().slice(0, 1000) || null })
    .eq("id", b.quote.id)
    .eq("status", "envoye")
    .select("id")
    .maybeSingle();
  if (!data) return { ok: false, code: "closed" };
  if (b.quote.lead_id) await db.from("leads").update({ status: "perdu" }).eq("id", b.quote.lead_id);
  after(async () => {
    await notifyOwner(
      `Devis ${b.quote.number} refusé`,
      [`${b.client.name} a refusé le devis ${b.quote.number}.`, reason.trim() ? `Motif : ${reason.trim().slice(0, 1000)}` : "Aucun motif indiqué."],
      b.client.email,
      `/admin/devis/${b.quote.id}`,
    );
  });
  return { ok: true };
}

export const SIGN_MAX_PER_HOUR = 10;

export type SignResult = { ok: true } | Fail<"invalid" | "no_contract" | "name" | "accept" | "rate" | "error">;

export async function signQuoteContract(
  token: string,
  input: { name: string; accepted: boolean; ipHash: string },
): Promise<SignResult> {
  const b = await findQuoteByToken(token);
  if (!b || b.quote.status !== "accepte") return { ok: false, code: "invalid" };
  const contract = b.contract;
  if (!contract) return { ok: false, code: "no_contract" };
  if (contract.status === "signe") return { ok: true };
  if (input.name.trim().length < 2) return { ok: false, code: "name" };
  if (!canSign({ signerName: input.name, accepted: input.accepted })) return { ok: false, code: "accept" };

  const db = createAdminClient();
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db
    .from("contracts")
    .select("id", { count: "exact", head: true })
    .eq("signer_ip_hash", input.ipHash)
    .gte("signed_at", since);
  if ((count ?? 0) >= SIGN_MAX_PER_HOUR) return { ok: false, code: "rate" };

  const { error } = await db.rpc("sign_contract", {
    p_contract_id: contract.id,
    p_signer_name: input.name.trim(),
    p_ip_hash: input.ipHash,
    p_actor: `client:${b.client.email}`,
  });
  if (error) return { ok: false, code: "error" };

  const locale = toLocale(b.quote.locale);
  const dep = depositCents(b.quote.total_cents, contract.deposit_percent);
  after(async () => {
    await sendMail(
      b.client.email,
      contractSignedMail(locale, {
        name: b.client.name,
        reference: b.quote.number,
        deposit: formatMoney(dep, toCurrency(b.quote.currency), locale),
        url: `${quoteUrl(site.url, locale, token)}/contrat`,
      }),
    );
    await notifyOwner(
      `Contrat signé : ${b.quote.number}`,
      [
        `${b.client.name} (${b.client.email}) a signé le contrat du devis ${b.quote.number}.`,
        `Acompte à encaisser : ${formatMoney(dep, toCurrency(b.quote.currency), "fr")}. L'horloge des 5 jours démarre à votre confirmation de l'acompte.`,
      ],
      b.client.email,
      `/admin/contrats/${contract.id}`,
    );
    // Conserve les PDF définitifs dans le bucket privé.
    const { data: inv } = await db.from("invoices").select("id").eq("contract_id", contract.id).eq("kind", "acompte").maybeSingle();
    await Promise.all([getDocument("contrat", contract.id), inv ? getDocument("facture", inv.id) : null]).catch(() => null);
  });
  return { ok: true };
}
