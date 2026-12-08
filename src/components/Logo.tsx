import Image from "next/image";

/** Logo officiel : les SVG de public/brand sont utilisés tels quels, jamais redessinés. */
const files = {
  compactClair: { src: "/brand/logo-compact-clair.svg", w: 406, h: 120 },
  compactSombre: { src: "/brand/logo-compact-sombre.svg", w: 406, h: 120 },
  horizontalClair: { src: "/brand/logo-horizontal-clair.svg", w: 393, h: 120 },
  symbole: { src: "/brand/logo-symbole-couleur.svg", w: 120, h: 120 },
} as const;

export function Logo({
  variant = "compactClair",
  height = 36,
  priority = false,
}: {
  variant?: keyof typeof files;
  height?: number;
  priority?: boolean;
}) {
  const f = files[variant];
  // Hauteur fixée, largeur proportionnelle : jamais déformé.
  return (
    <Image
      src={f.src}
      alt="AFLEC"
      width={Math.round((f.w / f.h) * height)}
      height={height}
      priority={priority}
      unoptimized
    />
  );
}
