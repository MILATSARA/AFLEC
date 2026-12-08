export interface LeadEmailData {
  fullName: string;
  organisation: string;
  email: string;
  phone: string;
  sector: string;
  service: string;
  message: string;
  locale: "fr" | "en";
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface Mail {
  subject: string;
  html: string;
  text: string;
}

function wrap(body: string): string {
  return `<div style="font-family:Arial,sans-serif;color:#14302A;line-height:1.5;max-width:560px">${body}</div>`;
}

/** E-mail interne : récapitulatif complet. */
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

/** Accusé de réception au demandeur, dans sa langue. */
export function applicantMail(d: LeadEmailData, replyDelayHours: number, serviceLabel: string): Mail {
  const fr = d.locale === "fr";
  const subject = fr ? "AFLEC : nous avons bien reçu votre demande" : "AFLEC: we received your request";
  const lines = fr
    ? [
        `Bonjour ${d.fullName},`,
        `Nous avons bien reçu votre demande (${serviceLabel}).`,
        `Nous revenons vers vous sous ${replyDelayHours} h environ.`,
        "Pour rappel, tout livrable est remis 5 jours maximum à compter de la signature du contrat.",
        "AFLEC, cabinet d'études économétriques et de données",
      ]
    : [
        `Hello ${d.fullName},`,
        `We received your request (${serviceLabel}).`,
        `We will get back to you within about ${replyDelayHours} h.`,
        "As a reminder, every deliverable is handed over within 5 days of contract signature.",
        "AFLEC, econometrics and data consulting",
      ];
  // Logo en PNG hébergé sur le site (pas de SVG dans les e-mails).
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  const logo = base
    ? `<p><img src="${base}/brand/logo-compact-clair.png" width="160" alt="AFLEC" style="height:auto"></p>`
    : "";
  return {
    subject,
    html: wrap(logo + lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")),
    text: lines.join("\n\n"),
  };
}
