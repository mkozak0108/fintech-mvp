import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { NavLinks } from "./nav-links";

export const metadata: Metadata = {
  title: "Card Ledger",
  description: "Append-only double-entry ledger for corporate cards",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="topbar">
            <Link href="/" className="brand">
              Meridian <span>/ card ledger</span>
            </Link>
            <NavLinks />
            <div className="who">EUR account</div>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
