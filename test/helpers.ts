import { sql } from "drizzle-orm";
import { accounts, cards } from "../src/db/schema";
import { db } from "../src/lib/db";
import { postFunding } from "../src/lib/ledger";

export async function resetDb(): Promise<void> {
  await db.execute(
    sql`truncate ledger_entries, holds, authorization_decisions, clearings, webhook_log, cards, accounts restart identity cascade`,
  );
}

export async function createAccount(fundCents: number): Promise<string> {
  const [account] = await db.insert(accounts).values({ name: "Test Co" }).returning();
  if (fundCents > 0) {
    await db.transaction((tx) => postFunding(tx, account.id, fundCents, "test funding"));
  }
  return account.id;
}

export async function createCard(
  accountId: string,
  overrides: Partial<{
    perTxLimitCents: number;
    dailyLimitCents: number;
    monthlyLimitCents: number;
    status: "active" | "frozen";
  }> = {},
): Promise<string> {
  const [card] = await db
    .insert(cards)
    .values({
      accountId,
      cardholder: "Test Holder",
      last4: "0000",
      perTxLimitCents: overrides.perTxLimitCents ?? 10_000_000,
      dailyLimitCents: overrides.dailyLimitCents ?? 10_000_000,
      monthlyLimitCents: overrides.monthlyLimitCents ?? 10_000_000,
      status: overrides.status ?? "active",
    })
    .returning();
  return card.id;
}

export async function ledgerTotal(): Promise<number> {
  const res = await db.execute(
    sql`select coalesce(sum(amount_cents), 0) as total from ledger_entries`,
  );
  return Number((res.rows[0] as { total: string }).total);
}

export async function countRows(where: { entryType?: string; holdId?: string }): Promise<number> {
  // Counts events, not rows: only the real-account side of each pair.
  const res = await db.execute(sql`
    select count(*)::int as n from ledger_entries
    where account_ref like 'ACCOUNT:%'
      and (${where.entryType ?? null}::text is null or entry_type = ${where.entryType ?? null})
      and (${where.holdId ?? null}::uuid is null or hold_id = ${where.holdId ?? null})
  `);
  return (res.rows[0] as { n: number }).n;
}

export function expireHoldNow(holdId: string) {
  return db.execute(
    sql`update holds set expires_at = now() - interval '1 minute' where id = ${holdId}`,
  );
}
