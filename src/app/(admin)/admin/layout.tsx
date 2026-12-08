import type { Metadata } from "next";
import "../../globals.css";

export const metadata: Metadata = {
  title: "Administration AFLEC",
  robots: { index: false, follow: false },
};

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
