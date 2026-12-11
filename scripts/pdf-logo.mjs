// Encode le logo officiel (PNG, octet pour octet) en base64 pour les PDF : évite de dépendre
// du système de fichiers de la fonction serverless. Relancer si le logo change.
import fs from "node:fs";
const png = fs.readFileSync("public/brand/logo-horizontal-clair.png");
const out = `// Généré par scripts/pdf-logo.mjs à partir de public/brand/logo-horizontal-clair.png : ne pas modifier.\nexport const LOGO_PNG_DATA_URI =\n  "data:image/png;base64,${png.toString("base64")}";\n`;
fs.writeFileSync("src/lib/pdf/logo-data.ts", out);
console.log(`logo: ${png.length} octets`);
