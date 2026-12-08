import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("errors");
  return (
    <div>
      <h1 className="text-4xl font-bold">{t("notFoundTitle")}</h1>
      <p className="mt-2 text-muted">{t("notFoundText")}</p>
      <Link href="/" className="mt-6 inline-block rounded bg-ink px-5 py-3 font-semibold text-paper">
        {t("home")}
      </Link>
    </div>
  );
}
