import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { site } from "@/config/site";
import { DELIVERY_MAX_DAYS } from "@/config/site";
import { formatMoney, type Currency } from "@/lib/commercial/money";
import type { ContractBody } from "@/lib/commercial/contract";
import { formatDate } from "@/lib/format";
import { translator } from "@/lib/i18n-server";
import { LOGO_PNG_DATA_URI } from "./logo-data";

// Marque : Ink #14302A, Vert pousse #5BAA4B, Fond #F7F6F1, Bordure #E3E0D4, texte secondaire #4F6159.
const C = { ink: "#14302A", grow: "#5BAA4B", paper: "#F7F6F1", line: "#E3E0D4", muted: "#4F6159" };

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 64, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9.5, color: C.ink, lineHeight: 1.4 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 22 },
  logo: { width: 128 },
  titleBox: { alignItems: "flex-end" },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", lineHeight: 1.15 },
  ref: { fontSize: 11, color: C.muted, marginTop: 5 },
  parties: { flexDirection: "row", gap: 24, marginBottom: 18 },
  party: { flex: 1, padding: 10, backgroundColor: C.paper, borderRadius: 3 },
  label: { fontSize: 8, color: C.muted, textTransform: "uppercase", marginBottom: 3 },
  bold: { fontFamily: "Helvetica-Bold" },
  table: { marginTop: 4 },
  th: { flexDirection: "row", backgroundColor: C.ink, color: "#FFFFFF", paddingVertical: 5, paddingHorizontal: 6, fontFamily: "Helvetica-Bold" },
  tr: { flexDirection: "row", paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  cDesc: { flex: 4.6 },
  cQty: { flex: 1.1, textAlign: "right" },
  cUnit: { flex: 2.7, textAlign: "right" },
  cDelay: { flex: 1.9, textAlign: "right" },
  cAmount: { flex: 2, textAlign: "right" },
  totals: { marginTop: 10, alignSelf: "flex-end", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grand: { fontFamily: "Helvetica-Bold", fontSize: 12, borderTopWidth: 1.5, borderTopColor: C.ink, paddingTop: 4, marginTop: 3 },
  note: { marginTop: 14, color: C.muted, fontSize: 8.5 },
  box: { marginTop: 14, padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 3 },
  clauseTitle: { fontFamily: "Helvetica-Bold", marginTop: 9 },
  mono: { fontFamily: "Courier", fontSize: 7.5, color: C.muted },
  footer: { position: "absolute", left: 40, right: 40, bottom: 26, fontSize: 7.5, color: C.muted, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 5 },
  watermark: { position: "absolute", top: 330, left: 70, fontSize: 70, fontFamily: "Helvetica-Bold", color: "#E9E6DA", transform: "rotate(-30deg)" },
  stamp: { fontSize: 16, fontFamily: "Helvetica-Bold", color: C.grow, borderWidth: 2, borderColor: C.grow, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3, alignSelf: "flex-start", marginTop: 8 },
});

export interface PdfClient {
  name: string;
  organisation?: string | null;
  email: string;
  country?: string | null;
}

export interface PdfLine {
  label: string;
  qty: number;
  unitCents: number;
  lineCents: number;
  lotNo?: number;
  deliveryDays?: number;
}

function Footer({ locale }: { locale: string }) {
  const t = translator(locale, "docs.common");
  return (
    <View style={s.footer} fixed>
      <Text>
        {site.name} · {site.fullName} · {site.city} · {t("nif")}: {site.legal.nif} · {t("stat")}: {site.legal.stat} · {t("address")}: {site.legal.address}
      </Text>
      <Text render={({ pageNumber, totalPages }) => t("page", { n: pageNumber, total: totalPages })} />
    </View>
  );
}

function Header({ title, reference, extra }: { title: string; reference: string; extra?: string }) {
  return (
    <View style={s.head}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- composant Image de react-pdf, pas une balise HTML */}
      <Image src={LOGO_PNG_DATA_URI} style={s.logo} />
      <View style={s.titleBox}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.ref}>{reference}</Text>
        {extra ? <Text style={s.ref}>{extra}</Text> : null}
      </View>
    </View>
  );
}

function Parties({ locale, client, providerTitle, clientTitle }: { locale: string; client: PdfClient; providerTitle: string; clientTitle: string }) {
  const t = translator(locale, "docs.common");
  return (
    <View style={s.parties}>
      <View style={s.party}>
        <Text style={s.label}>{providerTitle}</Text>
        <Text style={s.bold}>{site.name}</Text>
        <Text>{site.fullName}</Text>
        <Text>{t("founderLine", { name: site.founder })}</Text>
        <Text>{site.city}</Text>
        <Text>{t("nif")}: {site.legal.nif} · {t("stat")}: {site.legal.stat}</Text>
        <Text>{t("address")}: {site.legal.address}</Text>
      </View>
      <View style={s.party}>
        <Text style={s.label}>{clientTitle}</Text>
        <Text style={s.bold}>{client.name}</Text>
        {client.organisation ? <Text>{client.organisation}</Text> : null}
        <Text>{client.email}</Text>
        {client.country ? <Text>{client.country}</Text> : null}
      </View>
    </View>
  );
}

function LinesTable({ locale, lines, currency, showDelay }: { locale: string; lines: PdfLine[]; currency: Currency; showDelay: boolean }) {
  const t = translator(locale, "docs.common");
  return (
    <View style={s.table}>
      <View style={s.th}>
        <Text style={s.cDesc}>{t("description")}</Text>
        <Text style={s.cQty}>{t("qty")}</Text>
        <Text style={s.cUnit}>{t("unitPrice")}</Text>
        {showDelay ? <Text style={s.cDelay}>{t("lot")}</Text> : null}
        <Text style={s.cAmount}>{t("amount")}</Text>
      </View>
      {lines.map((l, i) => (
        <View key={i} style={s.tr} wrap={false}>
          <Text style={s.cDesc}>{l.label}</Text>
          <Text style={s.cQty}>{String(l.qty)}</Text>
          <Text style={s.cUnit}>{formatMoney(l.unitCents, currency, locale)}</Text>
          {showDelay ? (
            <Text style={s.cDelay}>
              {l.lotNo ?? ""} / {t("days", { count: l.deliveryDays ?? DELIVERY_MAX_DAYS })}
            </Text>
          ) : null}
          <Text style={s.cAmount}>{formatMoney(l.lineCents, currency, locale)}</Text>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Devis
// ---------------------------------------------------------------------------
export interface QuotePdfData {
  locale: string;
  number: string;
  createdAt: string;
  validUntil: string | null;
  draft: boolean;
  client: PdfClient;
  currency: Currency;
  lines: PdfLine[];
  totalCents: number;
  depositPercent: number;
  depositCents: number;
  notes: string;
}

export function QuoteDocument({ d }: { d: QuotePdfData }) {
  const c = translator(d.locale, "docs.common");
  const q = translator(d.locale, "docs.quote");
  return (
    <Document title={`${q("title")} ${d.number}`} author={site.name} language={d.locale}>
      <Page size="A4" style={s.page}>
        {d.draft ? <Text style={s.watermark}>{c("draft")}</Text> : null}
        <Header title={q("title")} reference={d.number} extra={`${c("date")} : ${formatDate(d.createdAt, d.locale)}`} />
        <Parties locale={d.locale} client={d.client} providerTitle={translator(d.locale, "docs.contract")("provider")} clientTitle={c("client")} />
        {d.validUntil ? (
          <Text style={{ marginBottom: 6 }}>
            {q("validUntil")} : <Text style={s.bold}>{formatDate(d.validUntil, d.locale)}</Text>
          </Text>
        ) : null}
        <LinesTable locale={d.locale} lines={d.lines} currency={d.currency} showDelay />
        <View style={s.totals}>
          <View style={[s.totalRow, s.grand]}>
            <Text>{c("total")}</Text>
            <Text>{formatMoney(d.totalCents, d.currency, d.locale)}</Text>
          </View>
          <Text style={{ marginTop: 4, color: C.muted }}>
            {q("deposit", { percent: d.depositPercent, amount: formatMoney(d.depositCents, d.currency, d.locale) })}
          </Text>
        </View>
        <Text style={s.note}>{q("deliveryRule", { days: DELIVERY_MAX_DAYS })}</Text>
        {d.notes ? (
          <View style={s.box}>
            <Text style={s.label}>{q("notes")}</Text>
            <Text>{d.notes}</Text>
          </View>
        ) : null}
        <Text style={s.note}>{q("howToAccept")}</Text>
        <Text style={s.note}>{c("todoNotice")}</Text>
        <Footer locale={d.locale} />
      </Page>
    </Document>
  );
}

// ---------------------------------------------------------------------------
// Contrat (rendu à partir du contenu figé : jamais recomposé après coup)
// ---------------------------------------------------------------------------
export interface ContractPdfData {
  locale: string;
  body: ContractBody;
  signed: { name: string; at: string; contentHash: string; signatureHash: string } | null;
  contentHash: string | null;
}

export function ContractDocument({ d }: { d: ContractPdfData }) {
  const t = translator(d.locale, "docs.contract");
  const c = translator(d.locale, "docs.common");
  const b = d.body;
  return (
    <Document title={`${t("title")} ${b.reference}`} author={site.name} language={d.locale}>
      <Page size="A4" style={s.page}>
        <Header title={t("title")} reference={`${t("reference")} ${b.reference}`} extra={`${t("version")} : ${b.version}`} />
        <Parties locale={d.locale} client={b.client} providerTitle={t("provider")} clientTitle={t("client")} />
        <Text style={[s.bold, { marginBottom: 4 }]}>{t("lines")}</Text>
        <LinesTable
          locale={d.locale}
          currency={b.currency}
          showDelay
          lines={b.items.map((i) => ({ label: i.label, qty: i.qty, unitCents: i.unitCents, lineCents: i.lineCents, lotNo: i.lotNo, deliveryDays: i.deliveryDays }))}
        />
        <View style={s.totals}>
          <View style={[s.totalRow, s.grand]}>
            <Text>{c("total")}</Text>
            <Text>{formatMoney(b.totalCents, b.currency, d.locale)}</Text>
          </View>
        </View>
        {b.clauses.map((cl, i) => (
          <View key={i} wrap={false}>
            <Text style={s.clauseTitle}>{cl.title}</Text>
            <Text>{cl.text}</Text>
          </View>
        ))}
        <View style={s.box} wrap={false}>
          <Text style={s.label}>{t("signedBlock")}</Text>
          <Text>{b.electronicNotice}</Text>
          {d.signed ? (
            <View style={{ marginTop: 6 }}>
              <Text>
                {t("signedBy")} <Text style={s.bold}>{d.signed.name}</Text> · {t("signedAt")} {formatDate(d.signed.at, d.locale)} ({new Date(d.signed.at).toISOString()})
              </Text>
              <Text style={s.mono}>{t("contentHash")} : {d.signed.contentHash}</Text>
              <Text style={s.mono}>{t("signatureHash")} : {d.signed.signatureHash}</Text>
            </View>
          ) : (
            <View style={{ marginTop: 6 }}>
              <Text style={s.bold}>{t("notSigned")}</Text>
              {d.contentHash ? <Text style={s.mono}>{t("contentHash")} : {d.contentHash}</Text> : null}
            </View>
          )}
        </View>
        <Text style={s.note}>{c("todoNotice")}</Text>
        <Footer locale={d.locale} />
      </Page>
    </Document>
  );
}

// ---------------------------------------------------------------------------
// Facture
// ---------------------------------------------------------------------------
export interface InvoicePdfData {
  locale: string;
  number: string;
  kind: "acompte" | "solde" | "abonnement" | "boutique";
  issuedAt: string;
  dueDate: string | null;
  paidAt: string | null;
  cancelled: boolean;
  client: PdfClient;
  currency: Currency;
  lines: PdfLine[];
  totalCents: number;
  reference: string | null;
}

export function InvoiceDocument({ d }: { d: InvoicePdfData }) {
  const t = translator(d.locale, "docs.invoice");
  const c = translator(d.locale, "docs.common");
  return (
    <Document title={`${t(`kinds.${d.kind}`)} ${d.number}`} author={site.name} language={d.locale}>
      <Page size="A4" style={s.page}>
        {d.cancelled ? <Text style={s.watermark}>×</Text> : null}
        <Header
          title={t(`kinds.${d.kind}`)}
          reference={d.number}
          extra={`${t("issuedAt")} ${formatDate(d.issuedAt, d.locale)}`}
        />
        <Parties locale={d.locale} client={d.client} providerTitle={translator(d.locale, "docs.contract")("provider")} clientTitle={c("client")} />
        {d.reference ? (
          <Text style={{ marginBottom: 6 }}>
            {t("reference")} : <Text style={s.bold}>{d.reference}</Text>
          </Text>
        ) : null}
        <LinesTable locale={d.locale} lines={d.lines} currency={d.currency} showDelay={false} />
        <View style={s.totals}>
          <View style={[s.totalRow, s.grand]}>
            <Text>{c("total")}</Text>
            <Text>{formatMoney(d.totalCents, d.currency, d.locale)}</Text>
          </View>
        </View>
        {d.paidAt ? (
          <View>
            <Text style={s.stamp}>{t("paid")}</Text>
            <Text style={{ marginTop: 3, color: C.muted }}>
              {t("paidOn")} {formatDate(d.paidAt, d.locale)}
            </Text>
          </View>
        ) : d.dueDate ? (
          <Text style={{ marginTop: 10 }}>
            {t("dueDate")} <Text style={s.bold}>{formatDate(d.dueDate, d.locale)}</Text>
          </Text>
        ) : null}
        <View style={s.box}>
          <Text style={s.label}>{t("paymentTitle")}</Text>
          <Text>{t("paymentTodo")}</Text>
        </View>
        <Text style={s.note}>{c("todoNotice")}</Text>
        <Footer locale={d.locale} />
      </Page>
    </Document>
  );
}

export async function renderPdf(element: ReactElement): Promise<Buffer> {
  // renderToBuffer attend un élément <Document> : nos composants en renvoient un.
  return renderToBuffer(element as Parameters<typeof renderToBuffer>[0]);
}
