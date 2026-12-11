import type { Locale } from "@/i18n/routing";

export interface LeadEmailData {
  fullName: string;
  organisation: string;
  email: string;
  phone: string;
  sector: string;
  service: string;
  message: string;
  locale: Locale;
}

export interface Mail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function siteBase(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
}

/** Gabarit commun : le logo est un PNG hébergé sur le site (pas de SVG dans les e-mails). */
export function wrap(body: string, footer = ""): string {
  const base = siteBase();
  const logo = base
    ? `<p><img src="${base}/brand/logo-compact-clair.png" width="160" alt="AFLEC" style="height:auto"></p>`
    : "";
  return `<div style="font-family:Arial,sans-serif;color:#14302A;line-height:1.5;max-width:560px">${logo}${body}${
    footer ? `<hr style="border:none;border-top:1px solid #E3E0D4"><p style="font-size:12px;color:#4F6159">${footer}</p>` : ""
  }</div>`;
}

export const paragraphs = (lines: string[]) => lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("");

/** E-mail interne (en français) : récapitulatif complet de la demande. */
export function ownerMail(d: LeadEmailData): Mail {
  const rows: [string, string][] = [
    ["Nom", d.fullName],
    ["Organisation", d.organisation || "-"],
    ["E-mail", d.email],
    ["Téléphone", d.phone || "-"],
    ["Secteur", d.sector],
    ["Besoin", d.service],
    ["Langue", d.locale],
  ];
  const html = wrap(
    `<h2>Nouvelle demande AFLEC</h2><ul>${rows
      .map(([k, v]) => `<li><strong>${k} :</strong> ${escapeHtml(v)}</li>`)
      .join("")}</ul><p><strong>Message :</strong></p><p>${escapeHtml(d.message).replace(/\n/g, "<br>")}</p>`,
  );
  const text = `Nouvelle demande AFLEC\n\n${rows.map(([k, v]) => `${k} : ${v}`).join("\n")}\n\nMessage :\n${d.message}`;
  return { subject: `Nouvelle demande : ${d.fullName}`, html, text };
}

const applicantCopy: Record<Locale, (name: string, hours: number, service: string) => { subject: string; lines: string[] }> = {
  fr: (name, hours, service) => ({
    subject: "AFLEC : nous avons bien reçu votre demande",
    lines: [
      `Bonjour ${name},`,
      `Nous avons bien reçu votre demande (${service}).`,
      `Nous revenons vers vous sous ${hours} h environ.`,
      "Pour rappel, tout livrable est remis 5 jours maximum à compter de la signature du contrat et de la réception de l'acompte.",
      "AFLEC, cabinet d'études économétriques et de données",
    ],
  }),
  en: (name, hours, service) => ({
    subject: "AFLEC: we received your request",
    lines: [
      `Hello ${name},`,
      `We received your request (${service}).`,
      `We will get back to you within about ${hours} h.`,
      "As a reminder, every deliverable is handed over within 5 days of contract signature and receipt of the deposit.",
      "AFLEC, econometrics and data consulting",
    ],
  }),
  // Ébauche malagasy : à faire relire par un locuteur natif (messages/_review.json).
  mg: (name, hours, service) => ({
    subject: "AFLEC: voaray ny fangatahanao",
    lines: [
      `Manao ahoana ${name},`,
      `Voaray ny fangatahanao (${service}).`,
      `Hiverina aminao izahay afaka ora ${hours} eo ho eo.`,
      "Fampahatsiahivana: ny zavatra rehetra atolotra dia omena ao anatin'ny 5 andro farafahabetsany manomboka amin'ny sonian'ny fifanarahana sy ny fandraisana ny tombon-trosa aloha.",
      "AFLEC, biraon'ny fanadihadiana ekonometrika sy angon-drakitra",
    ],
  }),
};

/** Accusé de réception au demandeur, dans sa langue (fr, en, mg). */
export function applicantMail(d: LeadEmailData, replyDelayHours: number, serviceLabel: string): Mail {
  const c = applicantCopy[d.locale](d.fullName, replyDelayHours, serviceLabel);
  return { subject: c.subject, html: wrap(paragraphs(c.lines)), text: c.lines.join("\n\n") };
}

const confirmCopy: Record<Locale, { subject: string; lines: (url: string) => string[]; button: string }> = {
  fr: {
    subject: "AFLEC : confirmez votre inscription à la newsletter",
    lines: (url) => [
      "Vous avez demandé à recevoir la newsletter d'AFLEC.",
      "Pour confirmer votre inscription, ouvrez ce lien et cliquez sur le bouton de confirmation :",
      url,
      "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : aucune inscription ne sera faite.",
    ],
    button: "Confirmer mon inscription",
  },
  en: {
    subject: "AFLEC: confirm your newsletter subscription",
    lines: (url) => [
      "You asked to receive the AFLEC newsletter.",
      "To confirm your subscription, open this link and click the confirmation button:",
      url,
      "If you did not make this request, ignore this message: nothing will be subscribed.",
    ],
    button: "Confirm my subscription",
  },
  // Ébauche malagasy : à relire.
  mg: {
    subject: "AFLEC: ekeo ny fisoratanao anarana amin'ny taratasy fanairana",
    lines: (url) => [
      "Nangataka ianao mba handray ny taratasy fanairan'ny AFLEC.",
      "Raha hanamafy ny fisoratanao anarana, sokafy ity rohy ity ary tsindrio ny bokotra fanamafisana:",
      url,
      "Raha tsy ianao no nangataka izany, avelao fotsiny ity hafatra ity: tsy hisy fisoratana anarana atao.",
    ],
    button: "Hanamafy ny fisoratako anarana",
  },
};

export function newsletterConfirmMail(locale: Locale, url: string): Mail {
  const c = confirmCopy[locale];
  const lines = c.lines(url);
  const body =
    paragraphs(lines.slice(0, 2)) +
    `<p><a href="${escapeHtml(url)}" style="background:#14302A;color:#F7F6F1;padding:10px 16px;text-decoration:none;border-radius:4px">${escapeHtml(c.button)}</a></p>` +
    paragraphs(lines.slice(3));
  return { subject: c.subject, html: wrap(body), text: lines.join("\n\n") };
}

const unsubCopy: Record<Locale, string> = {
  fr: "Se désinscrire",
  en: "Unsubscribe",
  mg: "Hijanona tsy handray",
};

/** Un envoi de newsletter : le lien de désinscription est présent dans chaque message. */
export function newsletterMail(locale: Locale, subject: string, bodyText: string, unsubscribeUrl: string): Mail {
  const label = unsubCopy[locale];
  const html = wrap(
    bodyText
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
      .join(""),
    `<a href="${escapeHtml(unsubscribeUrl)}">${escapeHtml(label)}</a>`,
  );
  return { subject, html, text: `${bodyText}\n\n--\n${label} : ${unsubscribeUrl}` };
}
