import type { Locale } from "@/i18n/routing";
import { escapeHtml, paragraphs, wrap, type Mail } from "./templates";

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="background:#14302A;color:#F7F6F1;padding:10px 16px;text-decoration:none;border-radius:4px">${escapeHtml(label)}</a></p>`;

function build(subject: string, intro: string[], cta: { url: string; label: string } | null, outro: string[]): Mail {
  const html = wrap(paragraphs(intro) + (cta ? button(cta.url, cta.label) : "") + paragraphs(outro));
  const text = [...intro, ...(cta ? [`${cta.label} : ${cta.url}`] : []), ...outro].join("\n\n");
  return { subject, html, text };
}

export interface QuoteMailData {
  name: string;
  number: string;
  url: string;
  validUntil: string | null;
  total: string;
}

const quoteSent: Record<Locale, (d: QuoteMailData) => Mail> = {
  fr: (d) =>
    build(
      `Votre devis AFLEC ${d.number}`,
      [`Bonjour ${d.name},`, `Voici votre devis ${d.number} d'un montant de ${d.total}${d.validUntil ? `, valable jusqu'au ${d.validUntil}` : ""}.`],
      { url: d.url, label: "Consulter et accepter le devis" },
      ["Chaque lot est livré au plus tard 5 jours après la signature du contrat et la réception de l'acompte.", "Ce lien est personnel : ne le transférez pas."],
    ),
  en: (d) =>
    build(
      `Your AFLEC quote ${d.number}`,
      [`Hello ${d.name},`, `Here is your quote ${d.number} for ${d.total}${d.validUntil ? `, valid until ${d.validUntil}` : ""}.`],
      { url: d.url, label: "View and accept the quote" },
      ["Each lot is delivered no later than 5 days after the contract is signed and the deposit is received.", "This link is personal: please do not forward it."],
    ),
  mg: (d) =>
    build(
      `Ny tolo-bidin'ny AFLEC ${d.number}`,
      [`Salama ${d.name},`, `Ity ny tolo-bidinao ${d.number}, vola ${d.total}${d.validUntil ? `, manan-kery hatramin'ny ${d.validUntil}` : ""}.`],
      { url: d.url, label: "Jereo sy ekeo ny tolo-bidy" },
      ["Ny ampahany rehetra dia atolotra ao anatin'ny 5 andro farafahabetsany aorian'ny sonian'ny fifanarahana sy ny fandraisana ny tombon-trosa aloha.", "Manokana ity rohy ity: aza aroso amin'ny hafa."],
    ),
};

export function quoteSentMail(locale: Locale, d: QuoteMailData): Mail {
  return quoteSent[locale](d);
}

export interface QuoteAcceptedMailData {
  name: string;
  number: string;
  url: string;
}

const quoteAccepted: Record<Locale, (d: QuoteAcceptedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Devis ${d.number} accepté : signez le contrat`,
      [`Bonjour ${d.name},`, `Merci d'avoir accepté le devis ${d.number}. Il reste à lire et signer le contrat.`],
      { url: d.url, label: "Lire et signer le contrat" },
      ["La signature est une acceptation électronique simple."],
    ),
  en: (d) =>
    build(
      `Quote ${d.number} accepted: sign the contract`,
      [`Hello ${d.name},`, `Thank you for accepting quote ${d.number}. The contract now needs to be read and signed.`],
      { url: d.url, label: "Read and sign the contract" },
      ["The signature is a simple electronic acceptance."],
    ),
  mg: (d) =>
    build(
      `Voaaiky ny tolo-bidy ${d.number}: soniavo ny fifanarahana`,
      [`Salama ${d.name},`, `Misaotra nanaiky ny tolo-bidy ${d.number}. Mbola mila vakiana sy soniavina ny fifanarahana.`],
      { url: d.url, label: "Vakio ary soniavo ny fifanarahana" },
      ["Fankatoavana an-elektronika tsotra ny sonia."],
    ),
};

export function quoteAcceptedMail(locale: Locale, d: QuoteAcceptedMailData): Mail {
  return quoteAccepted[locale](d);
}

export interface ContractSignedMailData {
  name: string;
  reference: string;
  deposit: string;
  /** Page de suivi (commande) ou page du devis. */
  url: string;
}

const contractSigned: Record<Locale, (d: ContractSignedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Contrat signé : ${d.reference}`,
      [
        `Bonjour ${d.name},`,
        `Votre contrat ${d.reference} est signé et la facture d'acompte de ${d.deposit} est émise.`,
        "Le délai de livraison démarre à la réception de l'acompte. Le lien ci-dessous vous indique comment le régler et vous permet de déclarer votre paiement.",
      ],
      { url: d.url, label: "Suivre et télécharger les documents" },
      ["Conservez cet e-mail : le lien donne accès à votre contrat et à votre facture."],
    ),
  en: (d) =>
    build(
      `Contract signed: ${d.reference}`,
      [
        `Hello ${d.name},`,
        `Your contract ${d.reference} is signed and the ${d.deposit} deposit invoice has been issued.`,
        "The delivery period starts when the deposit is received. The link below shows how to pay it and lets you declare your payment.",
      ],
      { url: d.url, label: "Track and download your documents" },
      ["Keep this e-mail: the link gives access to your contract and invoice."],
    ),
  mg: (d) =>
    build(
      `Voasonia ny fifanarahana: ${d.reference}`,
      [
        `Salama ${d.name},`,
        `Voasonia ny fifanarahanao ${d.reference} ary natao ny faktioran'ny tombon-trosa aloha ${d.deposit}.`,
        "Ny fotoana fanaterana dia manomboka rehefa voaray ny tombon-trosa aloha. Ny rohy eto ambany dia mampiseho ny fomba handoavana azy ary ahafahanao manambara ny fandoavam-bolanao.",
      ],
      { url: d.url, label: "Araho ary alaivo ny taratasy" },
      ["Tehirizo ity mailaka ity: ny rohy dia ahafahanao mahita ny fifanarahana sy ny faktiora."],
    ),
};

export function contractSignedMail(locale: Locale, d: ContractSignedMailData): Mail {
  return contractSigned[locale](d);
}

/** Notification interne (en français) : un événement commercial vient de se produire. */
export function internalMail(subject: string, lines: string[], adminUrl?: string): Mail {
  return build(subject, lines, adminUrl ? { url: adminUrl, label: "Ouvrir dans l'administration" } : null, []);
}

export interface DepositReceivedMailData {
  name: string;
  reference: string;
  /** Date limite du premier lot, déjà formatée. */
  dueDate: string;
  /** Page de suivi si elle existe (commande), sinon null. */
  url: string | null;
}

const depositReceived: Record<Locale, (d: DepositReceivedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Acompte reçu : ${d.reference}`,
      [`Bonjour ${d.name},`, `Nous avons bien reçu l'acompte de ${d.reference}. Le délai de livraison court dès aujourd'hui : le premier lot vous est remis au plus tard le ${d.dueDate}.`],
      d.url ? { url: d.url, label: "Suivre l'avancement" } : null,
      ["Si une information manque pour tenir ce délai, nous vous le signalons sans attendre."],
    ),
  en: (d) =>
    build(
      `Deposit received: ${d.reference}`,
      [`Hello ${d.name},`, `We have received the deposit for ${d.reference}. The delivery period starts today: the first lot is delivered no later than ${d.dueDate}.`],
      d.url ? { url: d.url, label: "Track progress" } : null,
      ["If anything is missing to meet this deadline, we will tell you right away."],
    ),
  mg: (d) =>
    build(
      `Voaray ny tombon-trosa aloha: ${d.reference}`,
      [`Salama ${d.name},`, `Voaray ny tombon-trosa aloha ho an'ny ${d.reference}. Manomboka anio ny fotoana fanaterana: ny ampahany voalohany dia atolotra farafahatarany ny ${d.dueDate}.`],
      d.url ? { url: d.url, label: "Araho ny fandehanany" } : null,
      ["Raha misy fampahalalana tsy ampy hahatana io fe-potoana io, holazainay avy hatrany."],
    ),
};

export function depositReceivedMail(locale: Locale, d: DepositReceivedMailData): Mail {
  return depositReceived[locale](d);
}
