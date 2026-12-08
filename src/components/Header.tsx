import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./Logo";
import { LanguageSwitcher } from "./LanguageSwitcher";

export function Header() {
  const t = useTranslations("nav");
  const links = [
    { href: "/", label: t("home") },
    { href: "/offres", label: t("offers") },
    { href: "/realisations", label: t("work") },
    { href: "/a-propos", label: t("about") },
    { href: "/contact", label: t("contact") },
  ] as const;
  return (
    <header className="border-b border-line bg-paper">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" aria-label="AFLEC">
          <Logo variant="compactClair" height={36} priority />
        </Link>
        <nav aria-label="Principal" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="py-2 text-muted hover:text-ink">
              {l.label}
            </Link>
          ))}
          <LanguageSwitcher label={t("language")} />
        </nav>
      </div>
    </header>
  );
}
