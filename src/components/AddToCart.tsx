import { getTranslations } from "next-intl/server";
import { SubmitButton } from "./SubmitButton";
import { addToCartAction } from "@/app/(site)/[locale]/panier/actions";

/** Bouton « Commander » : ajoute le forfait au panier (formulaire serveur, fonctionne sans JavaScript). */
export async function AddToCart({ code, locale }: { code: string; locale: string }) {
  const t = await getTranslations({ locale, namespace: "common" });
  return (
    <form action={addToCartAction}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="locale" value={locale} />
      <SubmitButton>{t("order")}</SubmitButton>
    </form>
  );
}
