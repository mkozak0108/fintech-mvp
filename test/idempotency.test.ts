import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { authorize } from "../src/lib/authorize";
import { clear } from "../src/lib/clearing";
import { db } from "../src/lib/db";
import { countRows, createAccount, createCard, resetDb } from "./helpers";

describe("idempotency", () => {
  beforeEach(resetDb);

  it("same authorization_id twice: one hold, byte-identical responses", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    const input = {
      authorization_id: "dup_1",
      card_id: cardId,
      amount_cents: 40_000,
      merchant: "Coffee",
    };

    const first = await authorize(input);
    const second = await authorize(input);

    expect(second.status).toBe(first.status);
    expect(second.body).toBe(first.body);
    expect(await countRows({ entryType: "hold_place" })).toBe(1);
  });

  it("same authorization_id concurrently: one hold, identical responses", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    const input = {
      authorization_id: "dup_2",
      card_id: cardId,
      amount_cents: 40_000,
      merchant: "Coffee",
    };

    const [a, b] = await Promise.all([authorize(input), authorize({ ...input })]);

    expect(a.body).toBe(b.body);
    expect(a.status).toBe(b.status);
    expect(await countRows({ entryType: "hold_place" })).toBe(1);
    const holds = await db.execute(sql`select count(*)::int as n from holds`);
    expect((holds.rows[0] as { n: number }).n).toBe(1);
  });

  it("same clearing twice: one capture, byte-identical responses", async () => {
    const accountId = await createAccount(1_000_000);
    const cardId = await createCard(accountId);
    const auth = await authorize({
      authorization_id: "auth_c",
      card_id: cardId,
      amount_cents: 40_000,
      merchant: "Coffee",
    });
    expect(JSON.parse(auth.body).approved).toBe(true);

    const input = {
      processor_clearing_id: "clr_dup",
      authorization_id: "auth_c",
      captured_cents: 40_000,
    };
    const first = await clear(input);
    const second = await clear(input);

    expect(first.status).toBe(200);
    expect(second.body).toBe(first.body);
    expect(await countRows({ entryType: "capture" })).toBe(1);
    expect(await countRows({ entryType: "hold_release" })).toBe(1);
  });

  it("fund(0) is a no-op", async () => {
    const { fund } = await import("../src/lib/funding");
    const accountId = await createAccount(0);
    const result = await fund(accountId, 0);
    expect(result.funded).toBe(0);
    const rows = await db.execute(sql`select count(*)::int as n from ledger_entries`);
    expect((rows.rows[0] as { n: number }).n).toBe(0);
  });
});
