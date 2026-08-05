import type { Metadata } from "next";
import Link from "next/link";
import "./globals.scss";
import styles from "./layout.module.scss";
import { NavLinks } from "./nav-links";

export const metadata: Metadata = {
  title: "Card Ledger",
  description: "Append-only double-entry ledger for corporate cards",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className={styles.shell}>
          <header className={styles.topbar}>
            <Link href="/" className={styles.brand}>
              Meridian <span>/ card ledger</span>
            </Link>
            <NavLinks />
            <div className={styles.who}>EUR account</div>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
