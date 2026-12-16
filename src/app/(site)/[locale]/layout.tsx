import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Inter, Space_Grotesk } from "next/font/google";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { routing } from "@/i18n/routing";
import { ogLocale } from "@/lib/seo";
import { site } from "@/config/site";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import "../../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-grotesk", display: "swap" });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(site.url),
    title: { default: t("title"), template: "%s | AFLEC" },
    description: t("description"),
    openGraph: {
      title: t("title"),
      description: t("description"),
      type: "website",
      siteName: "AFLEC",
      locale: ogLocale[locale as keyof typeof ogLocale] ?? "fr_FR",
      images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "AFLEC" }],
    },
    twitter: { card: "summary_large_image", images: ["/brand/og.png"] },
    manifest: "/site.webmanifest",
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "nav" });
  // Seuls les composants client ont besoin de messages : on n'envoie pas tout le JSON au navigateur.
  const all = await getMessages();
  const clientMessages = { contact: all.contact, errors: all.errors, newsletter: all.newsletter, order: all.order, payment: all.payment, subscription: all.subscription, shop: { signup: (all.shop as Record<string, unknown>)?.signup, checkout: (all.shop as Record<string, unknown>)?.checkout } };

  const address = { "@type": "PostalAddress", addressLocality: "Antsiranana", addressCountry: "MG" };
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${site.url}/#organization`,
        name: site.name,
        alternateName: site.fullName,
        url: site.url,
        logo: `${site.url}/brand/logo-compact-clair.png`,
        founder: { "@type": "Person", name: site.founder },
        address,
        ...(site.contactEmail ? { email: site.contactEmail } : {}),
      },
      {
        "@type": "ProfessionalService",
        "@id": `${site.url}/#service`,
        name: site.name,
        url: `${site.url}/${locale}`,
        inLanguage: locale,
        areaServed: "MG",
        address,
        parentOrganization: { "@id": `${site.url}/#organization` },
      },
    ],
  };

  return (
    <html lang={locale} className={`${inter.variable} ${grotesk.variable}`}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <NextIntlClientProvider messages={clientMessages}>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:bg-white focus:p-2">
            {t("skip")}
          </a>
          <Header />
          <main id="main" className="mx-auto max-w-5xl px-4 py-10">
            {children}
          </main>
          <Footer locale={locale} />
        </NextIntlClientProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
