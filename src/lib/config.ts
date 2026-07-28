export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/fintech";

export const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? "dev-webhook-secret";

export const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

export const HOLD_TTL_DAYS = 7;
