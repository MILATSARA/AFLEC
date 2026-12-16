import type { Locale } from "@/i18n/routing";
import { escapeHtml, paragraphs, wrap, type Mail } from "./templates";

// Gabarits de la boutique (produits numériques et ressources gratuites). Les textes malgaches sont des ébauches
// à faire relire.

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="background:#14302A;color:#F7F6F1;padding:10px 16px;text-decoration:none;border-radius:4px">${escapeHtml(label)}</a></p>`;

function build(subject: string, intro: string[], cta: { url: string; label: string } | null, outro: string[]): Mail {
  const html = wrap(paragraphs(intro) + (cta ? button(cta.url, cta.label) : "") + paragraphs(outro));
  const text = [...intro, ...(cta ? [`${cta.label} : ${cta.url}`] : []), ...outro].join("\n\n");
  return { subject, html, text };
}

const PERSONAL: Record<Locale, string> = {
  fr: "Ce lien est personnel : ne le transférez pas.",
  en: "This link is personal: please do not forward it.",
  mg: "Manokana ity rohy ity: aza aroso amin'ny hafa.",
};

// ---------------------------------------------------------------------------
// Ressource gratuite : confirmation (double consentement) puis liens
// ---------------------------------------------------------------------------

export interface SignupConfirmMailData {
  title: string;
  url: string;
}

export function signupConfirmMail(locale: Locale, d: SignupConfirmMailData): Mail {
  if (locale === "en") {
    return build(
      `Confirm your request: ${d.title}`,
      [`You asked to receive the free resource "${d.title}" from AFLEC.`, "Please confirm your e-mail address to get your download link."],
      { url: d.url, label: "Confirm and get my download" },
      ["The link is valid for 7 days. If you did not make this request, ignore this message: nothing will be sent and nothing is kept without your confirmation."],
    );
  }
  if (locale === "mg") {
    return build(
      `Ekeo ny fangatahanao: ${d.title}`,
      [`Nangataka ny loharano maimaim-poana "${d.title}" avy amin'ny AFLEC ianao.`, "Ekeo ny adiresy mailakao mba hahazoana ny rohy fampidinana."],
      { url: d.url, label: "Ekeo ary alaivo ny rohy" },
      ["Manan-kery 7 andro ny rohy. Raha tsy ianao no nangataka, tsy ilaina ny mamaly: tsy hisy halefa."],
    );
  }
  return build(
    `Confirmez votre demande : ${d.title}`,
    [`Vous avez demandé la ressource gratuite « ${d.title} » d'AFLEC.`, "Confirmez votre adresse e-mail pour recevoir votre lien de téléchargement."],
    { url: d.url, label: "Confirmer et obtenir mon téléchargement" },
    ["Le lien est valable 7 jours. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : rien ne vous sera envoyé et rien n'est conservé sans votre confirmation."],
  );
}

export interface SignupLinksMailData {
  title: string;
  url: string;
  expires: string;
}

export function signupLinksMail(locale: Locale, d: SignupLinksMailData): Mail {
  if (locale === "en") {
    return build(
      `Your download: ${d.title}`,
      [`Thank you. Your free resource "${d.title}" is ready.`, `The link is valid until ${d.expires}.`],
      { url: d.url, label: "Download my resource" },
      [PERSONAL.en],
    );
  }
  if (locale === "mg") {
    return build(
      `Ny fampidinanao: ${d.title}`,
      [`Misaotra. Vonona ny loharano maimaim-poana "${d.title}".`, `Manan-kery hatramin'ny ${d.expires} ny rohy.`],
      { url: d.url, label: "Ampidino ny loharano" },
      [PERSONAL.mg],
    );
  }
  return build(
    `Votre téléchargement : ${d.title}`,
    [`Merci. Votre ressource gratuite « ${d.title} » est prête.`, `Le lien est valable jusqu'au ${d.expires}.`],
    { url: d.url, label: "Télécharger ma ressource" },
    [PERSONAL.fr],
  );
}

// ---------------------------------------------------------------------------
// Achat : livraison immédiate après la confirmation du paiement
// ---------------------------------------------------------------------------

export interface PurchaseDeliveredMailData {
  name: string;
  number: string;
  items: { title: string; url: string }[];
  expires: string;
  spaceUrl: string;
}

export function purchaseDeliveredMail(locale: Locale, d: PurchaseDeliveredMailData): Mail {
  const L = {
    fr: {
      subject: `Votre achat ${d.number} est prêt à télécharger`,
      hello: `Bonjour ${d.name},`,
      intro: `Votre paiement est confirmé : voici vos fichiers (commande ${d.number}).`,
      valid: `Les liens sont valables jusqu'au ${d.expires}, avec un nombre limité de téléchargements par fichier.`,
      space: "Vous les retrouverez à tout moment dans votre espace client, rubrique « Mes achats ».",
      personal: PERSONAL.fr,
    },
    en: {
      subject: `Your purchase ${d.number} is ready to download`,
      hello: `Hello ${d.name},`,
      intro: `Your payment is confirmed: here are your files (order ${d.number}).`,
      valid: `The links are valid until ${d.expires}, with a limited number of downloads per file.`,
      space: "You can always find them in your client area, under “My purchases”.",
      personal: PERSONAL.en,
    },
    mg: {
      subject: `Vonona ampidinina ny nividianao ${d.number}`,
      hello: `Salama ${d.name},`,
      intro: `Voaray ny fandoavanao: ireto ny rakitrao (baiko ${d.number}).`,
      valid: `Manan-kery hatramin'ny ${d.expires} ny rohy, ary voafetra ny isan'ny fampidinana isaky ny rakitra.`,
      space: "Ho hitanao foana ao amin'ny tontolonao, ao amin'ny « Ny novidiako ».",
      personal: PERSONAL.mg,
    },
  }[locale];
  const links = d.items.map((i) => `<li><a href="${escapeHtml(i.url)}">${escapeHtml(i.title)}</a></li>`).join("");
  const html = wrap(
    paragraphs([L.hello, L.intro]) + `<ul>${links}</ul>` + paragraphs([L.valid, L.space, L.personal]),
  );
  const text = [L.hello, L.intro, ...d.items.map((i) => `- ${i.title} : ${i.url}`), L.valid, `${L.space} ${d.spaceUrl}`, L.personal].join("\n\n");
  return { subject: L.subject, html, text };
}

// ---------------------------------------------------------------------------
// Commande de produits numériques : à régler pour recevoir les fichiers
// ---------------------------------------------------------------------------

export interface ProductOrderMailData {
  name: string;
  number: string;
  amount: string;
  url: string;
}

export function productOrderMail(locale: Locale, d: ProductOrderMailData): Mail {
  if (locale === "en") {
    return build(
      `Your order ${d.number}: payment to receive your files`,
      [`Hello ${d.name},`, `Thank you for your order ${d.number}. Amount to pay: ${d.amount}.`],
      { url: d.url, label: "See payment instructions" },
      ["Your files are delivered as soon as the payment is confirmed. " + PERSONAL.en],
    );
  }
  if (locale === "mg") {
    return build(
      `Ny baikonao ${d.number}: fandoavana hahazoana ny rakitra`,
      [`Salama ${d.name},`, `Misaotra ny baikonao ${d.number}. Vola aloa: ${d.amount}.`],
      { url: d.url, label: "Jereo ny fomba fandoavana" },
      ["Alefa avy hatrany ny rakitra rehefa voaray ny fandoavana. " + PERSONAL.mg],
    );
  }
  return build(
    `Votre commande ${d.number} : règlement pour recevoir vos fichiers`,
    [`Bonjour ${d.name},`, `Merci pour votre commande ${d.number}. Montant à régler : ${d.amount}.`],
    { url: d.url, label: "Voir comment payer" },
    ["Vos fichiers vous sont envoyés dès que le paiement est confirmé. " + PERSONAL.fr],
  );
}
