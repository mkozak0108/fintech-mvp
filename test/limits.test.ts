import { beforeEach, describe, expect, it } from "vitest";
import { authorize } from "../src/lib/authorize";
import { clear } from "../src/lib/clearing";
import { createAccount, createCard, resetDb } from "./helpers";

describe("card limits derived from the ledger", () => {
  beforeEach(resetDb);

  it("per-transaction limit declines before touching balances", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId, { perTxLimitCents: 50_000 });

    const result = await authorize({
      authorization_id: "limit_tx",
      card_id: cardId,
      amount_cents: 50_001,
      merchant: "Big Ticket",
    });
    expect(JSON.parse(result.body).reason).toBe("per_transaction_limit_exceeded");
  });

  it("daily limit counts active holds and captures, not expired noise", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId, { dailyLimitCents: 100_000 });

    const first = await authorize({
      authorization_id: "limit_d1",
      card_id: cardId,
      amount_cents: 60_000,
      merchant: "A",
    });
    expect(JSON.parse(first.body).approved).toBe(true);

    // Captured for less than the hold: the daily consumption drops to the
    // captured amount, freeing headroom for the next authorization.
    await clear({
      processor_clearing_id: "limit_clr",
      authorization_id: "limit_d1",
      captured_cents: 30_000,
    });

    const second = await authorize({
      authorization_id: "limit_d2",
      card_id: cardId,
      amount_cents: 65_000,
      merchant: "B",
    });
    expect(JSON.parse(second.body).approved).toBe(true);

    const third = await authorize({
      authorization_id: "limit_d3",
      card_id: cardId,
      amount_cents: 10_000,
      merchant: "C",
    });
    expect(JSON.parse(third.body).reason).toBe("daily_limit_exceeded");
  });

  it("frozen cards decline", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId, { status: "frozen" });

    const result = await authorize({
      authorization_id: "limit_frozen",
      card_id: cardId,
      amount_cents: 1_000,
      merchant: "Nope",
    });
    expect(JSON.parse(result.body).reason).toBe("card_frozen");
  });
});
