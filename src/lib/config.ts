export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/fintech";

export const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? "dev-webhook-secret";

// PORT is honored by `next dev`, so the debug panel's self-directed webhooks
// keep working when the launcher assigns a non-default port.
export const BASE_URL = process.env.BASE_URL ?? `http://localhost:${process.env.PORT ?? "3000"}`;

export const HOLD_TTL_DAYS = 7;
