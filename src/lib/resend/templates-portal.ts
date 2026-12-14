import type { Locale } from "@/i18n/routing";
import { escapeHtml, paragraphs, wrap, type Mail } from "./templates";

// Gabarits de l'espace client et des paiements. Les textes malgaches sont des ébauches à faire relire.

const button = (url: string, label: string) =>
  `<p><a href="${escapeHtml(url)}" style="background:#14302A;color:#F7F6F1;padding:10px 16px;text-decoration:none;border-radius:4px">${escapeHtml(label)}</a></p>`;

function build(subject: string, intro: string[], cta: { url: string; label: string } | null, outro: string[]): Mail {
  const html = wrap(paragraphs(intro) + (cta ? button(cta.url, cta.label) : "") + paragraphs(outro));
  const text = [...intro, ...(cta ? [`${cta.label} : ${cta.url}`] : []), ...outro].join("\n\n");
  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// Connexion à l'espace client
// ---------------------------------------------------------------------------

const loginLink: Record<Locale, (url: string) => Mail> = {
  fr: (url) =>
    build(
      "Votre lien de connexion AFLEC",
      ["Bonjour,", "Voici votre lien de connexion à l'espace client AFLEC. Il est à usage unique et valable peu de temps."],
      { url, label: "Me connecter" },
      ["Si vous n'êtes pas à l'origine de cette demande, ignorez simplement ce message."],
    ),
  en: (url) =>
    build(
      "Your AFLEC sign-in link",
      ["Hello,", "Here is your sign-in link to the AFLEC client area. It can be used once and is valid for a short time."],
      { url, label: "Sign in" },
      ["If you did not request it, simply ignore this message."],
    ),
  mg: (url) =>
    build(
      "Ny rohy hidiranao amin'ny AFLEC",
      ["Salama,", "Ity ny rohy hidiranao amin'ny toeran'ny mpanjifa AFLEC. Imbetsaka ihany no azo ampiasaina ary vetivety ihany no manan-kery."],
      { url, label: "Hiditra" },
      ["Raha tsy ianao no nangataka azy, avelao fotsiny ity hafatra ity."],
    ),
};

export function loginLinkMail(locale: Locale, url: string): Mail {
  return loginLink[locale](url);
}

// ---------------------------------------------------------------------------
// Démarrage du projet
// ---------------------------------------------------------------------------

export interface ProjectStartedLot {
  no: number;
  /** Échéance connue (premier lot) déjà formatée, sinon null : le lot démarre à la livraison du précédent. */
  due: string | null;
  days: number;
}

export interface ProjectStartedMailData {
  name: string;
  reference: string;
  lots: ProjectStartedLot[];
  url: string;
}

const lotLine: Record<Locale, (l: ProjectStartedLot) => string> = {
  fr: (l) => (l.due ? `Lot ${l.no} : au plus tard le ${l.due}` : `Lot ${l.no} : ${l.days} jours au plus après la livraison du lot précédent`),
  en: (l) => (l.due ? `Lot ${l.no}: no later than ${l.due}` : `Lot ${l.no}: within ${l.days} days after the previous lot is delivered`),
  mg: (l) => (l.due ? `Ampahany ${l.no}: farafahatarany ny ${l.due}` : `Ampahany ${l.no}: ${l.days} andro farafahabetsany aorian'ny fanaterana ny ampahany teo aloha`),
};

const projectStarted: Record<Locale, (d: ProjectStartedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Votre projet démarre : ${d.reference}`,
      [`Bonjour ${d.name},`, `Votre acompte est confirmé : le projet ${d.reference} démarre. Échéances de livraison :`, ...d.lots.map(lotLine.fr)],
      { url: d.url, label: "Ouvrir mon espace client" },
      ["Chaque lot est livré au plus tard 5 jours après le démarrage de son délai. Vous suivez le décompte dans votre espace."],
    ),
  en: (d) =>
    build(
      `Your project is starting: ${d.reference}`,
      [`Hello ${d.name},`, `Your deposit is confirmed: project ${d.reference} is starting. Delivery deadlines:`, ...d.lots.map(lotLine.en)],
      { url: d.url, label: "Open my client area" },
      ["Each lot is delivered no later than 5 days after its period starts. You can follow the countdown in your client area."],
    ),
  mg: (d) =>
    build(
      `Manomboka ny tetikasanao: ${d.reference}`,
      [`Salama ${d.name},`, `Voamarina ny tombon-trosa aloha: manomboka ny tetikasa ${d.reference}. Ireto ny fe-potoana fanaterana:`, ...d.lots.map(lotLine.mg)],
      { url: d.url, label: "Sokafy ny toerako" },
      ["Ny ampahany rehetra dia atolotra farafahabetsany 5 andro aorian'ny fanombohan'ny fe-potoany. Azonao arahina ao amin'ny toerako ny isan'andro sisa."],
    ),
};

export function projectStartedMail(locale: Locale, d: ProjectStartedMailData): Mail {
  return projectStarted[locale](d);
}

// ---------------------------------------------------------------------------
// Lot livré
// ---------------------------------------------------------------------------

export interface LotDeliveredMailData {
  name: string;
  reference: string;
  lotNo: number;
  lotTitle: string;
  url: string;
  /** Nouvelle remise après une demande de correction. */
  revision: number;
}

const lotDelivered: Record<Locale, (d: LotDeliveredMailData) => Mail> = {
  fr: (d) =>
    build(
      `${d.revision > 0 ? "Lot corrigé" : "Lot livré"} : ${d.reference}, lot ${d.lotNo}`,
      [`Bonjour ${d.name},`, `Le lot ${d.lotNo} (${d.lotTitle}) de votre projet ${d.reference} ${d.revision > 0 ? "a été corrigé et remis" : "est livré"} : vous pouvez le télécharger dans votre espace client.`],
      { url: d.url, label: "Télécharger les livrables" },
      ["Vous pouvez le valider ou demander une correction depuis votre espace."],
    ),
  en: (d) =>
    build(
      `${d.revision > 0 ? "Lot corrected" : "Lot delivered"}: ${d.reference}, lot ${d.lotNo}`,
      [`Hello ${d.name},`, `Lot ${d.lotNo} (${d.lotTitle}) of your project ${d.reference} ${d.revision > 0 ? "has been corrected and delivered again" : "has been delivered"}: you can download it from your client area.`],
      { url: d.url, label: "Download the deliverables" },
      ["You can approve it or request a correction from your client area."],
    ),
  mg: (d) =>
    build(
      `${d.revision > 0 ? "Voatsara ny ampahany" : "Natolotra ny ampahany"}: ${d.reference}, ampahany ${d.lotNo}`,
      [`Salama ${d.name},`, `Ny ampahany ${d.lotNo} (${d.lotTitle}) amin'ny tetikasanao ${d.reference} ${d.revision > 0 ? "dia voatsara ary natolotra indray" : "dia natolotra"}: azonao alaina ao amin'ny toerako.`],
      { url: d.url, label: "Alaivo ny vokatra" },
      ["Azonao ekena na angatahana hatsaraina ao amin'ny toerako."],
    ),
};

export function lotDeliveredMail(locale: Locale, d: LotDeliveredMailData): Mail {
  return lotDelivered[locale](d);
}

// ---------------------------------------------------------------------------
// Paiement confirmé / rejeté
// ---------------------------------------------------------------------------

export interface PaymentConfirmedMailData {
  name: string;
  number: string;
  amount: string;
  /** Reste à payer sur la facture (déjà formaté) ; null si elle est soldée. */
  remaining: string | null;
  url: string;
}

const paymentConfirmed: Record<Locale, (d: PaymentConfirmedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Paiement reçu : facture ${d.number}`,
      [`Bonjour ${d.name},`, `Nous avons bien reçu votre paiement de ${d.amount} pour la facture ${d.number}.`, d.remaining ? `Reste à régler : ${d.remaining}.` : "La facture est soldée. Merci !"],
      { url: d.url, label: "Voir mes factures" },
      [],
    ),
  en: (d) =>
    build(
      `Payment received: invoice ${d.number}`,
      [`Hello ${d.name},`, `We have received your payment of ${d.amount} for invoice ${d.number}.`, d.remaining ? `Remaining balance: ${d.remaining}.` : "The invoice is settled. Thank you!"],
      { url: d.url, label: "View my invoices" },
      [],
    ),
  mg: (d) =>
    build(
      `Voaray ny fandoavam-bola: faktiora ${d.number}`,
      [`Salama ${d.name},`, `Voaray ny fandoavam-bolanao ${d.amount} ho an'ny faktiora ${d.number}.`, d.remaining ? `Sisa tsy mbola voaloa: ${d.remaining}.` : "Efa voaloa ny faktiora. Misaotra!"],
      { url: d.url, label: "Jereo ny faktiorako" },
      [],
    ),
};

export function paymentConfirmedMail(locale: Locale, d: PaymentConfirmedMailData): Mail {
  return paymentConfirmed[locale](d);
}

export interface PaymentRejectedMailData {
  name: string;
  number: string;
  reason: string | null;
  url: string;
}

const paymentRejected: Record<Locale, (d: PaymentRejectedMailData) => Mail> = {
  fr: (d) =>
    build(
      `Paiement non validé : facture ${d.number}`,
      [`Bonjour ${d.name},`, `Nous n'avons pas pu valider le paiement déclaré pour la facture ${d.number}${d.reason ? ` (${d.reason})` : ""}.`, "Vérifiez la référence de la transaction et déclarez-la à nouveau depuis votre espace, ou répondez simplement à ce message."],
      { url: d.url, label: "Déclarer mon paiement" },
      [],
    ),
  en: (d) =>
    build(
      `Payment not validated: invoice ${d.number}`,
      [`Hello ${d.name},`, `We could not validate the payment declared for invoice ${d.number}${d.reason ? ` (${d.reason})` : ""}.`, "Please check the transaction reference and declare it again from your client area, or simply reply to this message."],
      { url: d.url, label: "Declare my payment" },
      [],
    ),
  mg: (d) =>
    build(
      `Tsy voamarina ny fandoavam-bola: faktiora ${d.number}`,
      [`Salama ${d.name},`, `Tsy nahomby ny fanamarinana ny fandoavam-bola nambara ho an'ny faktiora ${d.number}${d.reason ? ` (${d.reason})` : ""}.`, "Hamarino ny laharana fampiasana ary ambarao indray ao amin'ny toerako, na valio fotsiny ity hafatra ity."],
      { url: d.url, label: "Ambarao ny fandoavam-bola" },
      [],
    ),
};

export function paymentRejectedMail(locale: Locale, d: PaymentRejectedMailData): Mail {
  return paymentRejected[locale](d);
}

// ---------------------------------------------------------------------------
// Rappel de facture impayée : trois niveaux, toujours courtois
// ---------------------------------------------------------------------------

export interface InvoiceReminderMailData {
  name: string;
  number: string;
  amount: string;
  dueDate: string;
  url: string;
}

type Reminder = (d: InvoiceReminderMailData) => Mail;

const reminderFr: Reminder[] = [
  (d) =>
    build(
      `Rappel : facture ${d.number}`,
      [`Bonjour ${d.name},`, `Sauf erreur de notre part, la facture ${d.number} de ${d.amount}, échue le ${d.dueDate}, n'est pas encore réglée.`, "Si vous avez déjà payé, merci d'ignorer ce message ou de nous indiquer la référence de votre transaction."],
      { url: d.url, label: "Régler ou déclarer mon paiement" },
      [],
    ),
  (d) =>
    build(
      `Second rappel : facture ${d.number}`,
      [`Bonjour ${d.name},`, `Nous revenons vers vous au sujet de la facture ${d.number} de ${d.amount}, échue le ${d.dueDate}.`, "Pour ne pas retarder votre projet, merci de la régler ou de déclarer votre paiement depuis votre espace."],
      { url: d.url, label: "Régler ou déclarer mon paiement" },
      ["Une difficulté ? Répondez à ce message, nous cherchons une solution avec vous."],
    ),
  (d) =>
    build(
      `Dernier rappel amiable : facture ${d.number}`,
      [`Bonjour ${d.name},`, `La facture ${d.number} de ${d.amount}, échue le ${d.dueDate}, reste impayée. Ceci est notre dernier rappel amiable.`],
      { url: d.url, label: "Régler ou déclarer mon paiement" },
      ["Si vous rencontrez une difficulté, répondez à ce message : nous trouverons une solution ensemble."],
    ),
];

const reminderEn: Reminder[] = [
  (d) =>
    build(
      `Reminder: invoice ${d.number}`,
      [`Hello ${d.name},`, `Unless we are mistaken, invoice ${d.number} for ${d.amount}, due on ${d.dueDate}, has not been settled yet.`, "If you have already paid, please ignore this message or send us your transaction reference."],
      { url: d.url, label: "Pay or declare my payment" },
      [],
    ),
  (d) =>
    build(
      `Second reminder: invoice ${d.number}`,
      [`Hello ${d.name},`, `We are following up on invoice ${d.number} for ${d.amount}, due on ${d.dueDate}.`, "To avoid delaying your project, please pay it or declare your payment from your client area."],
      { url: d.url, label: "Pay or declare my payment" },
      ["Any difficulty? Reply to this message and we will look for a solution with you."],
    ),
  (d) =>
    build(
      `Final friendly reminder: invoice ${d.number}`,
      [`Hello ${d.name},`, `Invoice ${d.number} for ${d.amount}, due on ${d.dueDate}, is still unpaid. This is our final friendly reminder.`],
      { url: d.url, label: "Pay or declare my payment" },
      ["If you are facing a difficulty, reply to this message and we will find a solution together."],
    ),
];

const reminderMg: Reminder[] = [
  (d) =>
    build(
      `Fampahatsiahivana: faktiora ${d.number}`,
      [`Salama ${d.name},`, `Raha tsy diso izahay, ny faktiora ${d.number} (${d.amount}), tokony ho voaloa ny ${d.dueDate}, dia mbola tsy voaloa.`, "Raha efa nandoa ianao, avelao fotsiny ity hafatra ity na lazao anay ny laharan'ny fandefasana."],
      { url: d.url, label: "Handoa na hanambara ny fandoavam-bola" },
      [],
    ),
  (d) =>
    build(
      `Fampahatsiahivana faharoa: faktiora ${d.number}`,
      [`Salama ${d.name},`, `Mifandray aminao indray izahay momba ny faktiora ${d.number} (${d.amount}), tokony ho voaloa ny ${d.dueDate}.`, "Mba tsy hanelingelina ny tetikasanao, mba aloavy na ambarao ao amin'ny toerako ny fandoavam-bola."],
      { url: d.url, label: "Handoa na hanambara ny fandoavam-bola" },
      ["Misy olana ve? Valio ity hafatra ity ary hikaroka vahaolana miaraka aminao izahay."],
    ),
  (d) =>
    build(
      `Fampahatsiahivana farany: faktiora ${d.number}`,
      [`Salama ${d.name},`, `Mbola tsy voaloa ny faktiora ${d.number} (${d.amount}), tokony ho voaloa ny ${d.dueDate}. Ity no fampahatsiahivana an-kalamanana farany.`],
      { url: d.url, label: "Handoa na hanambara ny fandoavam-bola" },
      ["Raha misy olana, valio ity hafatra ity ary hitady vahaolana miaraka izahay."],
    ),
];

const reminders: Record<Locale, Reminder[]> = { fr: reminderFr, en: reminderEn, mg: reminderMg };

export function invoiceReminderMail(locale: Locale, level: 1 | 2 | 3, d: InvoiceReminderMailData): Mail {
  return reminders[locale][level - 1](d);
}

// ---------------------------------------------------------------------------
// Nouveau message de l'équipe
// ---------------------------------------------------------------------------

const newMessage: Record<Locale, (name: string, url: string) => Mail> = {
  fr: (name, url) =>
    build("Nouveau message d'AFLEC", [`Bonjour ${name},`, "Vous avez un nouveau message dans votre espace client AFLEC."], { url, label: "Lire le message" }, []),
  en: (name, url) =>
    build("New message from AFLEC", [`Hello ${name},`, "You have a new message in your AFLEC client area."], { url, label: "Read the message" }, []),
  mg: (name, url) =>
    build("Hafatra vaovao avy amin'ny AFLEC", [`Salama ${name},`, "Manana hafatra vaovao ao amin'ny toeranao AFLEC ianao."], { url, label: "Vakio ny hafatra" }, []),
};

export function newMessageMail(locale: Locale, name: string, url: string): Mail {
  return newMessage[locale](name, url);
}
