import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { site } from "@/config/site";
import { LogoMark } from "./Logo";

export function Footer() {
  const t = useTranslations("footer");
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <LogoMark size={28} />
          <div>
            <p className="font-semibold text-ink">AFLEC</p>
            <p>{t("tagline")}</p>
            <p>{site.city}</p>
          </div>
        </div>
        <nav aria-label="Légal" className="flex flex-wrap gap-4">
          <Link href="/mentions-legales">{t("legal")}</Link>
          <Link href="/confidentialite">{t("privacy")}</Link>
          {site.contactEmail ? <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a> : null}
        </nav>
        <p>
          © {new Date().getFullYear()} {t("rights")}
        </p>
      </div>
    </footer>
  );
}
