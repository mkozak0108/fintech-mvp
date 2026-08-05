import { beforeEach, describe, expect, it } from "vitest";
import { authorize } from "../src/lib/authorize";
import { clear } from "../src/lib/clearing";
import { db } from "../src/lib/db";
import { balances } from "../src/lib/ledger";
import { createAccount, createCard, ledgerTotal, resetDb } from "./helpers";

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

describe("clearing", () => {
  beforeEach(resetDb);

  it("capture greater than hold debits the captured amount", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    await placeHold(cardId, "auth_over", 100_000);

    const result = await clear({
      processor_clearing_id: "clr_over",
      authorization_id: "auth_over",
      captured_cents: 112_500,
    });
    expect(result.status).toBe(200);

    const bal = await balances(db, accountId);
    expect(bal.currentCents).toBe(1_000_000 - 112_500);
    expect(bal.heldCents).toBe(0);
    expect(bal.availableCents).toBe(bal.currentCents);
    expect(await ledgerTotal()).toBe(0);
  });

  it("capture below hold releases the full hold and debits less", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    await placeHold(cardId, "auth_under", 100_000);

    const result = await clear({
      processor_clearing_id: "clr_under",
      authorization_id: "auth_under",
      captured_cents: 82_000,
    });
    expect(result.status).toBe(200);

    const bal = await balances(db, accountId);
    expect(bal.currentCents).toBe(1_000_000 - 82_000);
    expect(bal.heldCents).toBe(0);
    expect(await ledgerTotal()).toBe(0);
  });

  it("second clearing for the same hold with a new id is rejected", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    await placeHold(cardId, "auth_twice", 50_000);

    const first = await clear({
      processor_clearing_id: "clr_first",
      authorization_id: "auth_twice",
      captured_cents: 50_000,
    });
    expect(first.status).toBe(200);

    const second = await clear({
      processor_clearing_id: "clr_second",
      authorization_id: "auth_twice",
      captured_cents: 50_000,
    });
    expect(second.status).toBe(409);
    expect(JSON.parse(second.body).error).toBe("hold_already_captured");
  });

  it("clearing for an unknown authorization is a retryable 404", async () => {
    const result = await clear({
      processor_clearing_id: "clr_orphan",
      authorization_id: "never_authorized",
      captured_cents: 10_000,
    });
    expect(result.status).toBe(404);
  });
});
