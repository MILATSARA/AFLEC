// Génère les PNG, icônes et l'image Open Graph à partir des SVG de public/brand.
// Ne modifie jamais les SVG sources.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const brand = "public/brand";
const svg = (name) => fs.readFileSync(path.join(brand, name));
const png = (name, input, size) =>
  sharp(input, { density: 600 }).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();

// Symbole et icône : 1024 et 512 px
for (const base of ["logo-symbole-couleur", "logo-icone-carree"]) {
  for (const size of [1024, 512]) {
    fs.writeFileSync(path.join(brand, `${base}-${size}.png`), await png(base, svg(`${base}.svg`), size));
  }
}

// Icônes de l'application (à partir de l'icône carrée)
const icon = svg("logo-icone-carree.svg");
fs.writeFileSync("src/app/icon.png", await png("icon", icon, 512));
fs.writeFileSync("src/app/apple-icon.png", await png("apple", icon, 180));

// favicon.ico (16, 32, 48) : conteneur ICO avec PNG intégrés
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => png("ico", icon, s)));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((s, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(s, 0);
  e.writeUInt8(s, 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(images[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += images[i].length;
  return e;
});
fs.writeFileSync("src/app/favicon.ico", Buffer.concat([header, ...entries, ...images]));

// Logos horizontal et compact en PNG (e-mails, PDF) : le SVG n'est pas utilisable dans les e-mails
for (const [name, width] of [
  ["logo-horizontal-clair", 800],
  ["logo-compact-clair", 600],
]) {
  fs.writeFileSync(path.join(brand, `${name}.png`), await sharp(svg(`${name}.svg`), { density: 600 }).resize({ width }).png().toBuffer());
}

// Image Open Graph 1200x630, fond #F7F6F1
const logo = await sharp(svg("logo-horizontal-clair.svg"), { density: 600 }).resize({ width: 800 }).png().toBuffer();
fs.writeFileSync(
  path.join(brand, "og.png"),
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#F7F6F1" } })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toBuffer(),
);
console.log("brand:build terminé");
