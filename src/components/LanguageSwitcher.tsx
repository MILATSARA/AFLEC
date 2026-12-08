"use client";

import { useLocale } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

export function LanguageSwitcher({ label }: { label: string }) {
  const current = useLocale();
  const pathname = usePathname();
  return (
    <span className="flex items-center gap-1" role="group" aria-label={label}>
      {routing.locales.map((l) => (
        <Link
          key={l}
          href={pathname}
          locale={l}
          hrefLang={l}
          aria-current={l === current ? "true" : undefined}
          className={`rounded px-2 py-1 text-xs font-semibold uppercase ${
            l === current ? "bg-ink text-paper" : "text-muted hover:text-ink"
          }`}
        >
          {l}
        </Link>
      ))}
    </span>
  );
}
