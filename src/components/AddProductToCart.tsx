import { getTranslations } from "next-intl/server";
import { SubmitButton } from "./SubmitButton";
import { addProductAction } from "@/app/(site)/[locale]/panier/actions";

/** Bouton « Ajouter au panier » d'un produit numérique (formulaire serveur, fonctionne sans JavaScript). */
export async function AddProductToCart({ slug, locale }: { slug: string; locale: string }) {
  const t = await getTranslations({ locale, namespace: "shop.product" });
  return (
    <form action={addProductAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="locale" value={locale} />
      <SubmitButton>{t("add")}</SubmitButton>
    </form>
  );
}
