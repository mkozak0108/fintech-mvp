import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  currency: text("currency").notNull().default("EUR"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cards = pgTable("cards", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id),
  cardholder: text("cardholder").notNull(),
  last4: text("last4").notNull(),
  perTxLimitCents: bigint("per_tx_limit_cents", { mode: "number" }).notNull(),
  dailyLimitCents: bigint("daily_limit_cents", { mode: "number" }).notNull(),
  monthlyLimitCents: bigint("monthly_limit_cents", { mode: "number" }).notNull(),
  status: text("status", { enum: ["active", "frozen"] })
    .notNull()
    .default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Hold metadata only. Whether a hold is still active is never stored here —
// it is derived from the presence of a hold_release ledger entry.
export const holds = pgTable(
  "holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id),
    authorizationId: text("authorization_id").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    merchant: text("merchant").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("holds_authorization_id_uq").on(t.authorizationId),
    check("holds_amount_positive", sql`${t.amountCents} > 0`),
  ],
);

// The append-only double-entry ledger. Every economic event is a pair of rows
// with opposite signs; the whole table always sums to zero.
//
// Sign convention on the real-account row (system row is always the negation):
//   funding       +X   hold_place   +X (held bucket)
//   capture       -X   hold_release -X
// current = sum(funding, capture); held = sum(hold_place, hold_release);
// available = current - held.
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    accountRef: text("account_ref").notNull(),
    entryType: text("entry_type", {
      enum: ["funding", "hold_place", "hold_release", "capture"],
    }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    // hold_id lives ONLY on the real-account row of a pair. If it were copied to
    // the system-side row, one_release_per_hold would collide with its own pair.
    holdId: uuid("hold_id"),
    cardId: uuid("card_id"),
    counterpartyEntryId: bigint("counterparty_entry_id", { mode: "number" }),
    memo: text("memo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // "A hold resolves exactly once." The clearing-vs-expiry race is settled
    // here: the loser gets 23505 and re-reads to see what won.
    uniqueIndex("one_release_per_hold")
      .on(t.holdId)
      .where(sql`${t.entryType} = 'hold_release'`),
    index("ledger_account_ref_idx").on(t.accountRef, t.createdAt),
    index("ledger_card_idx").on(t.cardId, t.createdAt),
    index("ledger_hold_idx").on(t.holdId),
    check("ledger_amount_nonzero", sql`${t.amountCents} <> 0`),
    check(
      "ledger_hold_id_on_real_side_only",
      sql`${t.holdId} IS NULL OR ${t.accountRef} LIKE 'ACCOUNT:%'`,
    ),
  ],
);

// Append-only idempotency record for authorization webhooks. The stored body is
// returned verbatim on retries, byte for byte. Never UPDATEd: this is also the
// audit trail of what we told the processor.
export const authorizationDecisions = pgTable("authorization_decisions", {
  authorizationId: text("authorization_id").primaryKey(),
  approved: boolean("approved").notNull(),
  httpStatus: integer("http_status").notNull(),
  responseBody: text("response_body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Same idea for clearing webhooks, keyed by the processor's clearing id.
export const clearings = pgTable("clearings", {
  processorClearingId: text("processor_clearing_id").primaryKey(),
  holdId: uuid("hold_id").notNull(),
  capturedCents: bigint("captured_cents", { mode: "number" }).notNull(),
  httpStatus: integer("http_status").notNull(),
  responseBody: text("response_body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Webhooks fired from the debug panel, so "replay last webhook verbatim" can
// re-send the exact same bytes and signature.
export const webhookLog = pgTable("webhook_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  endpoint: text("endpoint").notNull(),
  body: text("body").notNull(),
  signature: text("signature").notNull(),
  responseStatus: integer("response_status").notNull(),
  responseBody: text("response_body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
