// Single source of truth for app pages: the nav renders from this, and debug
// actions revalidate exactly these paths after mutating the ledger.
export const ROUTES = [
  { href: "/", label: "Dashboard" },
  { href: "/transactions", label: "Transactions" },
  { href: "/debug", label: "Debug" },
] as const;

export type AppRoute = (typeof ROUTES)[number]["href"];
