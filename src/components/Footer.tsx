import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { site } from "@/config/site";
import { Logo } from "./Logo";

export function Footer() {
  const t = useTranslations("footer");
  return (
    <footer className="mt-16 bg-ink text-paper">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Logo variant="compactSombre" height={32} />
          <p>{t("tagline")}</p>
          <p>{site.city}</p>
        </div>
        <nav aria-label="Légal" className="flex flex-wrap gap-4 underline-offset-2">
          <Link href="/mentions-legales" className="underline">{t("legal")}</Link>
          <Link href="/confidentialite" className="underline">{t("privacy")}</Link>
          {site.contactEmail ? (
            <a href={`mailto:${site.contactEmail}`} className="underline">{site.contactEmail}</a>
          ) : null}
        </nav>
        <p>
          © {new Date().getFullYear()} {t("rights")}
        </p>
      </div>
    </footer>
  );
}
