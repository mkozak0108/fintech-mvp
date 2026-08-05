import { sql } from "drizzle-orm";
import { ledgerEntries } from "@/db/schema";
import type { Db, Tx } from "./db";

export const SYSTEM = {
  externalFunding: "SYSTEM:EXTERNAL_FUNDING",
  holdsSuspense: "SYSTEM:HOLDS_SUSPENSE",
  clearing: "SYSTEM:CLEARING",
} as const;

export function accountRef(accountId: string): string {
  return `ACCOUNT:${accountId}`;
}

type DbLike = Db | Tx;

interface PairInput {
  accountId: string;
  systemRef: string;
  entryType: "funding" | "hold_place" | "hold_release" | "capture";
  // Signed delta as seen by the real account; the system row gets the negation,
  // so every pair (and therefore the whole table) sums to zero.
  accountAmountCents: number;
  holdId?: string;
  cardId?: string;
  memo?: string;
  at?: Date;
}

export async function postPair(dbx: DbLike, p: PairInput): Promise<void> {
  const at = p.at ?? new Date();
  const [system] = await dbx
    .insert(ledgerEntries)
    .values({
      accountRef: p.systemRef,
      entryType: p.entryType,
      amountCents: -p.accountAmountCents,
      memo: p.memo,
      createdAt: at,
    })
    .returning({ id: ledgerEntries.id });
  // hold_id goes on the real-account row only; the system row is linked via
  // counterparty_entry_id instead (see one_release_per_hold in the schema).
  await dbx.insert(ledgerEntries).values({
    accountRef: accountRef(p.accountId),
    entryType: p.entryType,
    amountCents: p.accountAmountCents,
    holdId: p.holdId,
    cardId: p.cardId,
    counterpartyEntryId: system.id,
    memo: p.memo,
    createdAt: at,
  });
}

export function postFunding(
  dbx: DbLike,
  accountId: string,
  amountCents: number,
  memo?: string,
  at?: Date,
) {
  return postPair(dbx, {
    accountId,
    systemRef: SYSTEM.externalFunding,
    entryType: "funding",
    accountAmountCents: amountCents,
    memo,
    at,
  });
}

export function postHoldPlace(
  dbx: DbLike,
  p: {
    accountId: string;
    cardId: string;
    holdId: string;
    amountCents: number;
    memo?: string;
    at?: Date;
  },
) {
  return postPair(dbx, {
    accountId: p.accountId,
    systemRef: SYSTEM.holdsSuspense,
    entryType: "hold_place",
    accountAmountCents: p.amountCents,
    holdId: p.holdId,
    cardId: p.cardId,
    memo: p.memo,
    at: p.at,
  });
}

// reason is stored in memo: 'captured' | 'expired'. The one_release_per_hold
// unique index makes this insert the single point where a hold resolves.
export function postHoldRelease(
  dbx: DbLike,
  p: {
    accountId: string;
    cardId: string;
    holdId: string;
    amountCents: number;
    reason: "captured" | "expired";
    at?: Date;
  },
) {
  return postPair(dbx, {
    accountId: p.accountId,
    systemRef: SYSTEM.holdsSuspense,
    entryType: "hold_release",
    accountAmountCents: -p.amountCents,
    holdId: p.holdId,
    cardId: p.cardId,
    memo: p.reason,
    at: p.at,
  });
}

export function postCapture(
  dbx: DbLike,
  p: {
    accountId: string;
    cardId: string;
    holdId: string;
    amountCents: number;
    memo?: string;
    at?: Date;
  },
) {
  return postPair(dbx, {
    accountId: p.accountId,
    systemRef: SYSTEM.clearing,
    entryType: "capture",
    accountAmountCents: -p.amountCents,
    holdId: p.holdId,
    cardId: p.cardId,
    memo: p.memo,
    at: p.at,
  });
}

export interface Balances {
  currentCents: number;
  heldCents: number;
  availableCents: number;
}

export async function balances(dbx: DbLike, accountId: string): Promise<Balances> {
  const res = await dbx.execute(sql`
    select
      coalesce(sum(amount_cents) filter (where entry_type in ('funding', 'capture')), 0) as current,
      coalesce(sum(amount_cents) filter (where entry_type in ('hold_place', 'hold_release')), 0) as held
    from ledger_entries
    where account_ref = ${accountRef(accountId)}
  `);
  const row = res.rows[0] as { current: string; held: string };
  const currentCents = Number(row.current);
  const heldCents = Number(row.held);
  return { currentCents, heldCents, availableCents: currentCents - heldCents };
}

// Limit consumption for a card in a period: holds placed in the period that are
// still unresolved (at their authorized amount) plus captures posted in the
// period (at their actual amount). Expired holds stop counting, and captures
// count what was really spent. Derived from the ledger every time - there is no
// counter to drift.
export async function cardSpendSince(dbx: DbLike, cardId: string, since: Date): Promise<number> {
  const res = await dbx.execute(sql`
    select
      coalesce((
        select sum(p.amount_cents)
        from ledger_entries p
        where p.entry_type = 'hold_place'
          and p.card_id = ${cardId}
          and p.created_at >= ${since}
          and not exists (
            select 1 from ledger_entries r
            where r.entry_type = 'hold_release' and r.hold_id = p.hold_id
          )
      ), 0)
      + coalesce((
        select -sum(c.amount_cents)
        from ledger_entries c
        where c.entry_type = 'capture'
          and c.card_id = ${cardId}
          and c.created_at >= ${since}
      ), 0) as spend
  `);
  return Number((res.rows[0] as { spend: string }).spend);
}

export function startOfToday(now = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function startOfMonth(now = new Date()): Date {
  const d = new Date(now);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}
