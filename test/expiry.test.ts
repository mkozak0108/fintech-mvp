import { beforeEach, describe, expect, it } from "vitest";
import { authorize } from "../src/lib/authorize";
import { clear } from "../src/lib/clearing";
import { db } from "../src/lib/db";
import { sweepExpiredHolds } from "../src/lib/expiry";
import { balances } from "../src/lib/ledger";
import {
  countRows,
  createAccount,
  createCard,
  expireHoldNow,
  ledgerTotal,
  resetDb,
} from "./helpers";

async function placeHold(cardId: string, authId: string, amountCents: number) {
  const result = await authorize({
    authorization_id: authId,
    card_id: cardId,
    amount_cents: amountCents,
    merchant: "Test Merchant",
  });
  const body = JSON.parse(result.body);
  expect(body.approved).toBe(true);
  return body.hold_id as string;
}

describe("expiry and the clearing-vs-expiry race", () => {
  beforeEach(resetDb);

  it("expired holds are released and available funds recover", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    const holdId = await placeHold(cardId, "auth_exp", 200_000);
    await expireHoldNow(holdId);

    const sweep = await sweepExpiredHolds();
    expect(sweep.released.map((r) => r.holdId)).toEqual([holdId]);

    const bal = await balances(db, accountId);
    expect(bal.currentCents).toBe(1_000_000);
    expect(bal.heldCents).toBe(0);

    // Sweep again: nothing left to do, resolve-once holds.
    const again = await sweepExpiredHolds();
    expect(again.released).toHaveLength(0);
    expect(await countRows({ entryType: "hold_release", holdId })).toBe(1);
  });

  it("late presentment: clearing after expiry captures against current balance", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    const holdId = await placeHold(cardId, "auth_late", 150_000);
    await expireHoldNow(holdId);
    await sweepExpiredHolds();

    const result = await clear({
      processor_clearing_id: "clr_late",
      authorization_id: "auth_late",
      captured_cents: 150_000,
    });
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body).late_presentment).toBe(true);

    const bal = await balances(db, accountId);
    expect(bal.currentCents).toBe(850_000);
    expect(bal.heldCents).toBe(0);
    // Exactly one release (the expiry) and one capture (the late clearing).
    expect(await countRows({ entryType: "hold_release", holdId })).toBe(1);
    expect(await countRows({ entryType: "capture", holdId })).toBe(1);
    expect(await ledgerTotal()).toBe(0);
  });

  it("clearing and expiry racing: the hold resolves exactly once, ledger stays consistent", async () => {
    for (let round = 0; round < 5; round++) {
      await resetDb();
      const accountId = await createAccount(1_000_000);
      const cardId = await createCard(accountId);
      const holdId = await placeHold(cardId, `auth_race_${round}`, 120_000);
      await expireHoldNow(holdId);

      const [clearing] = await Promise.all([
        clear({
          processor_clearing_id: `clr_race_${round}`,
          authorization_id: `auth_race_${round}`,
          captured_cents: 120_000,
        }),
        sweepExpiredHolds(),
      ]);

      // Whoever won, the invariants hold: one release, one capture, sum zero.
      expect(clearing.status).toBe(200);
      expect(await countRows({ entryType: "hold_release", holdId })).toBe(1);
      expect(await countRows({ entryType: "capture", holdId })).toBe(1);
      expect(await ledgerTotal()).toBe(0);

      const bal = await balances(db, accountId);
      expect(bal.currentCents).toBe(880_000);
      expect(bal.heldCents).toBe(0);
    }
  });
});
