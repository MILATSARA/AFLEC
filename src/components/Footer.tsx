import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { site } from "@/config/site";
import { Logo } from "./Logo";
import { NewsletterForm } from "./NewsletterForm";

export function Footer({ locale }: { locale: string }) {
  const t = useTranslations("footer");
  const n = useTranslations("nav");
  const nl = useTranslations("newsletter");
  const r = useTranslations("resources");
  const explore = [
    { href: "/offres", label: n("offers") },
    { href: "/methode", label: n("method") },
    { href: "/secteurs", label: n("sectors") },
    { href: "/realisations", label: n("work") },
    { href: "/ressources", label: n("resources") },
    { href: "/faq", label: n("faq") },
    { href: "/a-propos", label: n("about") },
    { href: "/contact", label: n("contact") },
  ] as const;
  return (
    <footer className="mt-16 bg-ink text-paper">
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 text-sm md:grid-cols-3">
        <div className="space-y-2">
          <Logo variant="compactSombre" height={32} />
          <p>{t("tagline")}</p>
          <p>{site.city}</p>
          {site.contactEmail ? (
            <p>
              <a href={`mailto:${site.contactEmail}`} className="underline">
                {site.contactEmail}
              </a>
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-6">
          <nav aria-label={t("explore")}>
            <p className="font-semibold">{t("explore")}</p>
            <ul className="mt-2 space-y-1">
              {explore.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="underline underline-offset-2">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={t("information")}>
            <p className="font-semibold">{t("information")}</p>
            <ul className="mt-2 space-y-1">
              <li>
                <Link href="/espace" className="underline underline-offset-2">
                  {t("portal")}
                </Link>
              </li>
              <li>
                <Link href="/mentions-legales" className="underline underline-offset-2">
                  {t("legal")}
                </Link>
              </li>
              <li>
                <Link href="/confidentialite" className="underline underline-offset-2">
                  {t("privacy")}
                </Link>
              </li>
              <li>
                <Link href="/cgv" className="underline underline-offset-2">
                  {t("terms")}
                </Link>
              </li>
              <li>
                {/* Flux RSS : fichier XML, pas une page de l'application */}
                <a href={`/${locale}/ressources/rss.xml`} className="underline underline-offset-2">
                  {r("rss")}
                </a>
              </li>
            </ul>
          </nav>
        </div>
        <section aria-labelledby="newsletter-title">
          <h2 id="newsletter-title" className="font-display text-base font-bold">
            {nl("title")}
          </h2>
          <p className="mb-3 mt-1">{nl("text")}</p>
          <NewsletterForm />
        </section>
      </div>
      <p className="border-t border-white/20 px-4 py-4 text-center text-xs">
        © {new Date().getFullYear()} {t("rights")}
      </p>
    </footer>
  );
}
