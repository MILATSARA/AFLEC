"use server";

import { redirect } from "next/navigation";
import { isLocale, routing } from "@/i18n/routing";
import { looksLikeToken } from "@/lib/newsletter";
import { acceptQuoteByToken, refuseQuoteByToken, signQuoteContract } from "@/lib/commercial/server/quotes";
import { requestIpHash } from "@/lib/commercial/server/request";

function read(formData: FormData) {
  const rawLocale = String(formData.get("locale") ?? "");
  const locale = isLocale(rawLocale) ? rawLocale : routing.defaultLocale;
  const token = String(formData.get("token") ?? "");
  return { locale, token, base: `/${locale}/devis/${encodeURIComponent(token)}` };
}

/** Acceptation du devis : mène ensuite à la page du contrat. */
export async function acceptQuoteAction(formData: FormData) {
  const { token, base } = read(formData);
  if (!looksLikeToken(token)) redirect(base);
  const r = await acceptQuoteByToken(token);
  if (!r.ok) redirect(`${base}?e=${r.code}`);
  redirect(`${base}/contrat`);
}

export async function refuseQuoteAction(formData: FormData) {
  const { token, base } = read(formData);
  if (!looksLikeToken(token)) redirect(base);
  const r = await refuseQuoteByToken(token, String(formData.get("reason") ?? ""));
  if (!r.ok) redirect(`${base}?e=${r.code}`);
  redirect(base);
}

/** Signature électronique simple : nom saisi + case cochée + horodatage et empreinte calculés en base. */
export async function signContractAction(formData: FormData) {
  const { token, base } = read(formData);
  if (!looksLikeToken(token)) redirect(base);
  const r = await signQuoteContract(token, {
    name: String(formData.get("signerName") ?? ""),
    accepted: formData.get("accept") === "on",
    ipHash: await requestIpHash(),
  });
  if (!r.ok) redirect(`${base}/contrat?e=${r.code}`);
  redirect(`${base}/contrat`);
}
