import { asc, eq, sql } from "drizzle-orm";
import { accounts, cards, holds, ledgerEntries, webhookLog } from "@/db/schema";
import { db } from "./db";
import {
  accountRef,
  balances,
  cardSpendSince,
  startOfMonth,
  startOfToday,
  type Balances,
} from "./ledger";

export async function getAccount() {
  const [account] = await db.select().from(accounts).orderBy(asc(accounts.createdAt)).limit(1);
  return account ?? null;
}

export interface CardWithSpend {
  id: string;
  cardholder: string;
  last4: string;
  status: "active" | "frozen";
  perTxLimitCents: number;
  dailyLimitCents: number;
  monthlyLimitCents: number;
  daySpendCents: number;
  monthSpendCents: number;
}

export async function getCardsWithSpend(accountId: string): Promise<CardWithSpend[]> {
  const rows = await db
    .select()
    .from(cards)
    .where(eq(cards.accountId, accountId))
    .orderBy(asc(cards.createdAt));
  return Promise.all(
    rows.map(async (c) => ({
      id: c.id,
      cardholder: c.cardholder,
      last4: c.last4,
      status: c.status,
      perTxLimitCents: c.perTxLimitCents,
      dailyLimitCents: c.dailyLimitCents,
      monthlyLimitCents: c.monthlyLimitCents,
      daySpendCents: await cardSpendSince(db, c.id, startOfToday()),
      monthSpendCents: await cardSpendSince(db, c.id, startOfMonth()),
    })),
  );
}

export async function getBalances(accountId: string): Promise<Balances> {
  return balances(db, accountId);
}

export interface ActiveHold {
  id: string;
  authorizationId: string;
  cardholder: string;
  last4: string;
  merchant: string;
  amountCents: number;
  placedAt: Date;
  expiresAt: Date;
}

export async function getActiveHolds(accountId: string): Promise<ActiveHold[]> {
  const res = await db.execute(sql`
    select h.id, h.authorization_id, c.cardholder, c.last4, h.merchant,
           h.amount_cents, h.placed_at, h.expires_at
    from holds h
    join cards c on c.id = h.card_id
    where h.account_id = ${accountId}
      and not exists (
        select 1 from ledger_entries r
        where r.entry_type = 'hold_release' and r.hold_id = h.id
      )
    order by h.placed_at desc
  `);
  return (res.rows as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    authorizationId: r.authorization_id as string,
    cardholder: r.cardholder as string,
    last4: r.last4 as string,
    merchant: r.merchant as string,
    amountCents: Number(r.amount_cents),
    placedAt: new Date(r.placed_at as string),
    expiresAt: new Date(r.expires_at as string),
  }));
}

export type EventKind = "funding" | "hold_place" | "capture" | "hold_expired";

export interface LedgerEvent {
  id: number;
  at: Date;
  kind: EventKind;
  // Signed effect on the available balance, which every event type moves.
  availableDeltaCents: number;
  availableAfterCents: number;
  amountCents: number;
  merchant: string | null;
  cardLabel: string | null;
  holdStatus: "active" | "captured" | "expired" | null;
  holdAmountCents: number | null;
  memo: string | null;
}

// One row per event as humans think of it. hold_release rows with memo
// 'captured' are folded into their capture row (they land in the same instant);
// their effect on the running available balance is carried by the capture row.
export async function getLedgerEvents(accountId: string): Promise<LedgerEvent[]> {
  const res = await db.execute(sql`
    select le.id, le.entry_type, le.amount_cents, le.memo, le.created_at, le.hold_id,
           h.merchant as hold_merchant, h.amount_cents as hold_amount_cents,
           c.cardholder, c.last4,
           r.memo as hold_resolution
    from ledger_entries le
    left join holds h on h.id = le.hold_id
    left join cards c on c.id = le.card_id
    left join ledger_entries r
      on le.entry_type = 'hold_place'
     and r.entry_type = 'hold_release' and r.hold_id = le.hold_id
    where le.account_ref = ${accountRef(accountId)}
    order by le.created_at asc, le.id asc
  `);

  const events: LedgerEvent[] = [];
  let available = 0;
  let pendingReleaseDelta = 0;

  for (const raw of res.rows as Record<string, unknown>[]) {
    const entryType = raw.entry_type as string;
    const amount = Number(raw.amount_cents);
    // available = (funding + capture) - (hold_place + hold_release), so the
    // delta is +amount for the first group and -amount for the second.
    const delta = entryType === "funding" || entryType === "capture" ? amount : -amount;
    available += delta;

    const cardLabel = raw.cardholder
      ? `${raw.cardholder as string} ··${raw.last4 as string}`
      : null;
    const merchant = (raw.hold_merchant as string | null) ?? (raw.memo as string | null);

    if (entryType === "hold_release" && raw.memo === "captured") {
      pendingReleaseDelta += delta;
      continue;
    }

    let kind: EventKind;
    let holdStatus: LedgerEvent["holdStatus"] = null;
    if (entryType === "funding") kind = "funding";
    else if (entryType === "capture") kind = "capture";
    else if (entryType === "hold_release") kind = "hold_expired";
    else {
      kind = "hold_place";
      const resolution = raw.hold_resolution as string | null;
      holdStatus =
        resolution === null ? "active" : resolution === "captured" ? "captured" : "expired";
    }

    const carried = kind === "capture" ? pendingReleaseDelta : 0;
    if (kind === "capture") pendingReleaseDelta = 0;

    events.push({
      id: Number(raw.id),
      at: new Date(raw.created_at as string),
      kind,
      availableDeltaCents: delta + carried,
      availableAfterCents: available,
      amountCents: Math.abs(amount),
      merchant,
      cardLabel,
      holdStatus,
      holdAmountCents: raw.hold_amount_cents === null ? null : Number(raw.hold_amount_cents),
      memo: raw.memo as string | null,
    });
  }

  return events.reverse();
}

export interface RawEntry {
  id: number;
  accountRef: string;
  entryType: string;
  amountCents: number;
  holdId: string | null;
  counterpartyEntryId: number | null;
  memo: string | null;
  createdAt: Date;
  pairKey: number;
}

export async function getRawLedger(): Promise<{ entries: RawEntry[]; totalCents: number }> {
  const rows = await db.select().from(ledgerEntries).orderBy(asc(ledgerEntries.id));
  let total = 0;
  const entries = rows.map((r) => {
    total += r.amountCents;
    return {
      id: r.id,
      accountRef: r.accountRef,
      entryType: r.entryType,
      amountCents: r.amountCents,
      holdId: r.holdId,
      counterpartyEntryId: r.counterpartyEntryId,
      memo: r.memo,
      createdAt: r.createdAt,
      // The system row of a pair is inserted first; the real row points back at
      // it, so the pair is keyed by the system row's id for visual grouping.
      pairKey: r.counterpartyEntryId ?? r.id,
    };
  });
  entries.sort((a, b) => a.pairKey - b.pairKey || a.id - b.id);
  return { entries, totalCents: total };
}

export async function getLastWebhook() {
  const [row] = await db
    .select()
    .from(webhookLog)
    .orderBy(sql`${webhookLog.id} desc`)
    .limit(1);
  return row ?? null;
}
