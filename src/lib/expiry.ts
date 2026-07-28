import { sql } from "drizzle-orm";
import { holds } from "@/db/schema";
import { db } from "./db";
import { postHoldRelease } from "./ledger";
import { isUniqueViolation } from "./pg-errors";

export interface SweepResult {
  scanned: number;
  released: { holdId: string; merchant: string; amountCents: number }[];
}

export async function sweepExpiredHolds(now = new Date()): Promise<SweepResult> {
  const expired = await db
    .select()
    .from(holds)
    .where(
      sql`${holds.expiresAt} <= ${now} and not exists (
        select 1 from ledger_entries r
        where r.entry_type = 'hold_release' and r.hold_id = ${holds.id}
      )`,
    );

  const released: SweepResult["released"] = [];
  for (const hold of expired) {
    try {
      await db.transaction((tx) =>
        postHoldRelease(tx, {
          accountId: hold.accountId,
          cardId: hold.cardId,
          holdId: hold.id,
          amountCents: hold.amountCents,
          reason: "expired",
        }),
      );
      released.push({ holdId: hold.id, merchant: hold.merchant, amountCents: hold.amountCents });
    } catch (e) {
      // A clearing slipped in between our scan and this release; it won.
      if (!isUniqueViolation(e, "one_release_per_hold")) throw e;
    }
  }
  return { scanned: expired.length, released };
}
