"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Dashboard" },
  { href: "/transactions", label: "Transactions" },
  { href: "/debug", label: "Debug" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={pathname === l.href ? "on" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
