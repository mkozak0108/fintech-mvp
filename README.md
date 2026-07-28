# fintech-mvp — card ledger with UI

> **AI-generated.** This project was built end-to-end by Claude (Anthropic's
> Claude Code) from a hand-written spec: schema, race handling, tests, UI, and
> this README. Human code review happens in follow-up iterations via PRs.

Corporate-card accounting as an append-only double-entry ledger, with a Next.js
UI on top. A simulated card processor POSTs signed authorization and clearing
webhooks; money is reserved as holds, captured for the actual cleared amount
(which may differ), and released automatically after 7 days if never cleared.

## Run it

Requires Node 22 and Docker.

```bash
npm install
npm run db:up        # Postgres 16 on localhost:5433
npm run migrate      # numbered .sql migrations in ./drizzle
npm run seed         # one account, 3 cards, a week of history
npm run dev          # http://localhost:3000
```

Tests run against a separate `fintech_test` database (created on the fly):

```bash
npm test
```

## What's where

- **Dashboard** — available vs current balance (available = current − held),
  cards with per-transaction / daily / monthly limits and live spend.
- **Transactions** — one row per event with status chips and a running
  available balance; toggle to the raw double-entry view to see the actual
  debit/credit pairs against `SYSTEM:*` accounts, with the whole-table sum
  (always €0.00) in the footer.
- **Debug** (dev-only) — fire signed webhooks at the app's own API: authorize,
  clear with an editable captured amount, replay the last webhook byte-for-byte
  (idempotency demo), run the expiry sweep, add funds. Raw request/response
  JSON is shown next to each call. Signatures are computed server-side, so the
  HMAC secret never reaches the browser.

## Stack

Next.js 15 (App Router, TS strict), Drizzle ORM over a single long-lived `pg`
Pool, Zod at the API and form boundaries, Vitest for the backend core. Raw SQL
(via `sql`) where the query is the point: balance aggregation, limit
consumption, partial-index races.

## Why ledger-only

There is no mutable balance column anywhere. Every economic event appends a
pair of rows (debit + credit, equal and opposite) to `ledger_entries` against a
contra account (`SYSTEM:EXTERNAL_FUNDING`, `SYSTEM:HOLDS_SUSPENSE`,
`SYSTEM:CLEARING`), so the table sums to zero at all times and every balance is
a `SUM` — auditable, replayable, impossible to drift. Entry types:

    current   = funding − capture
    held      = hold_place − hold_release (unreleased)
    available = current − held

Correctness lives in the database, not in application locks:

- **Overdraft prevention**: place-hold runs under SERIALIZABLE with bounded
  retry on 40001; the retry re-runs the whole closure and side effects happen
  only after commit.
- **A hold resolves exactly once**: a partial unique index
  (`one_release_per_hold` on `hold_id` where `entry_type = 'hold_release'`).
  The clearing-vs-expiry race is settled by this constraint — the loser gets
  23505 and re-reads to see what won. No advisory locks.
- **`hold_id` is set only on the real-account row of a pair** (the system-side
  row links back via `counterparty_entry_id`). If both rows carried it, the
  resolve-once index would collide with its own pair. A CHECK constraint
  enforces the convention.
- **Idempotency**: authorization decisions and clearings are append-only tables
  keyed by the processor's ids, written with `ON CONFLICT DO NOTHING RETURNING`
  plus a fallback SELECT in a fresh transaction (the CTE variant has a
  snapshot-visibility race; `DO UPDATE` would bloat an audit table). Retried
  webhooks get byte-identical responses from the stored body.
- **Limits** are computed from ledger data at decision time — active holds at
  their authorized amount plus captures at their actual amount — never from
  counters.
- Late presentment (clearing after expiry) is honored against the current
  balance; capture ≠ hold in both directions is supported; `fund(0)` is a no-op.

## The 2s authorization SLA in Next.js route handlers

The webhook path is one short SERIALIZABLE transaction plus a few index-backed
reads — single-digit milliseconds against a local Postgres. The pressure in
Next.js is everything around that: cold route compilation in dev, server
startup after deploy, and the fact that route handlers share the runtime with
page rendering, so a burst of SSR work can add latency to a webhook that a
dedicated Fastify process would never see. It works here because the handler
does nothing but the transaction; at real volume I'd carve the webhook
endpoints out into a small always-warm server (or keep Next but pin those
routes to a dedicated instance) and keep the UI on Next.

## What I'd change for production

- Real auth on every page and a proper multi-tenant model; the debug panel
  stays dev-only (it already 404s in production builds).
- Timestamped HMAC signatures (reject stale/replayed webhooks at the edge) and
  secret rotation; the current scheme verifies the raw body only.
- A scheduled expiry sweep (pg_cron or a worker loop with `FOR UPDATE SKIP
  LOCKED`) instead of a button.
- Ledger partitioning or periodic balance snapshots once `SUM` over an
  account's history stops being cheap; the append-only design makes snapshots
  trivially verifiable.
- Currency as a first-class column on entries with per-currency system
  accounts (everything here is EUR cents).
- Observability: p99 on the authorization endpoint, serialization-retry and
  23505 counters — those are the health signals of this design.
