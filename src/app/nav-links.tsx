"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROUTES } from "@/lib/routes";
import styles from "./layout.module.scss";

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav>
      {ROUTES.map((r) => (
        <Link key={r.href} href={r.href} className={pathname === r.href ? styles.on : undefined}>
          {r.label}
        </Link>
      ))}
    </nav>
  );
}
