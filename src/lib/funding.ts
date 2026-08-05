import { db } from "./db";
import { postFunding } from "./ledger";

export async function fund(
  accountId: string,
  amountCents: number,
  memo?: string,
): Promise<{ funded: number }> {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error("funding amount must be a non-negative integer");
  }
  // fund(0) is a no-op by contract: the ledger forbids zero-amount rows.
  if (amountCents === 0) return { funded: 0 };
  await db.transaction((tx) => postFunding(tx, accountId, amountCents, memo));
  return { funded: amountCents };
}
