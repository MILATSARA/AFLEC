import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "./Logo";
import { NavMenu, type NavItem } from "./NavMenu";

export function Header() {
  const t = useTranslations("nav");
  const items: NavItem[] = [
    { href: "/offres", label: t("offers") },
    { href: "/boutique", label: t("shop") },
    { href: "/methode", label: t("method") },
    { href: "/secteurs", label: t("sectors") },
    { href: "/realisations", label: t("work") },
    { href: "/ressources", label: t("resources") },
    { href: "/a-propos", label: t("about") },
    { href: "/contact", label: t("contact") },
  ];
  return (
    <header className="border-b border-line bg-paper">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" aria-label={`AFLEC, ${t("home")}`}>
          <Logo variant="compactClair" height={36} priority />
        </Link>
        <NavMenu items={items} menuLabel={t("menu")} mainLabel={t("main")} languageLabel={t("language")} />
      </div>
    </header>
  );
}
