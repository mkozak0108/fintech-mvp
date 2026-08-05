import { beforeEach, describe, expect, it } from "vitest";
import { authorize } from "../src/lib/authorize";
import { balances } from "../src/lib/ledger";
import { db } from "../src/lib/db";
import { createAccount, createCard, ledgerTotal, resetDb } from "./helpers";

describe("overdraft prevention under concurrency", () => {
  beforeEach(resetDb);

  it("two concurrent 30k authorizations against 50k: exactly one approved", async () => {
    const accountId = await createAccount(5_000_000);
    const cardId = await createCard(accountId);

    const results = await Promise.all([
      authorize({
        authorization_id: "race_a",
        card_id: cardId,
        amount_cents: 3_000_000,
        merchant: "M1",
      }),
      authorize({
        authorization_id: "race_b",
        card_id: cardId,
        amount_cents: 3_000_000,
        merchant: "M2",
      }),
    ]);

    const bodies = results.map((r) => JSON.parse(r.body));
    const approved = bodies.filter((b) => b.approved);
    const declined = bodies.filter((b) => !b.approved);
    expect(approved).toHaveLength(1);
    expect(declined).toHaveLength(1);
    expect(declined[0].reason).toBe("insufficient_available_funds");

    const bal = await balances(db, accountId);
    expect(bal.currentCents).toBe(5_000_000);
    expect(bal.heldCents).toBe(3_000_000);
    expect(bal.availableCents).toBe(2_000_000);
    expect(await ledgerTotal()).toBe(0);
  });

  it("20 concurrent 3k authorizations against 100k: all approved", async () => {
    const accountId = await createAccount(10_000_000);
    const cardId = await createCard(accountId);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        authorize({
          authorization_id: `bulk_${i}`,
          card_id: cardId,
          amount_cents: 300_000,
          merchant: `Merchant ${i}`,
        }),
      ),
    );

    const bodies = results.map((r) => JSON.parse(r.body));
    expect(bodies.filter((b) => b.approved)).toHaveLength(20);

    const bal = await balances(db, accountId);
    expect(bal.heldCents).toBe(6_000_000);
    expect(bal.availableCents).toBe(4_000_000);
    expect(await ledgerTotal()).toBe(0);
  });
});
