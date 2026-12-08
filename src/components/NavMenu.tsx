"use client";

import { useEffect, useRef } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { LanguageSwitcher } from "./LanguageSwitcher";

export interface NavItem {
  href: string;
  label: string;
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Navigation principale : barre horizontale à partir de lg, menu déroulant (details) en dessous.
 * Le menu se referme au changement de page et avec la touche Échap ; tout reste utilisable au clavier.
 */
export function NavMenu({
  items,
  menuLabel,
  mainLabel,
  languageLabel,
}: {
  items: NavItem[];
  menuLabel: string;
  mainLabel: string;
  languageLabel: string;
}) {
  const pathname = usePathname();
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (details.current) details.current.open = false;
  }, [pathname]);

  const link = (item: NavItem, extra: string) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={isActive(pathname, item.href) ? "page" : undefined}
      className={`${extra} hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink text-muted`}
    >
      {item.label}
    </Link>
  );

  return (
    <>
      <nav aria-label={mainLabel} className="hidden items-center gap-x-5 text-sm lg:flex">
        {items.map((i) => link(i, "py-2"))}
        <LanguageSwitcher label={languageLabel} />
      </nav>

      <details
        ref={details}
        className="relative lg:hidden"
        onKeyDown={(e) => {
          if (e.key === "Escape" && details.current?.open) {
            details.current.open = false;
            details.current.querySelector("summary")?.focus();
          }
        }}
      >
        <summary className="cursor-pointer list-none rounded [&::-webkit-details-marker]:hidden border border-line bg-white px-3 py-2 text-sm font-semibold">
          {menuLabel}
        </summary>
        <nav
          aria-label={mainLabel}
          className="absolute right-0 z-20 mt-2 flex w-64 flex-col rounded-lg border border-line bg-white p-3 text-sm shadow-lg"
        >
          {items.map((i) => link(i, "rounded px-2 py-3"))}
          <div className="mt-2 border-t border-line pt-3">
            <LanguageSwitcher label={languageLabel} />
          </div>
        </nav>
      </details>
    </>
  );
}
