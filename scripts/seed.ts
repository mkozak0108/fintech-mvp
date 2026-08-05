import { sql } from "drizzle-orm";
import { accounts, authorizationDecisions, cards, clearings, holds } from "../src/db/schema";
import { db, pool } from "../src/lib/db";
import { postCapture, postFunding, postHoldPlace, postHoldRelease } from "../src/lib/ledger";

const HOLD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function daysAgo(days: number, hour = 10, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

let authSeq = 0;
let clearingSeq = 0;

interface SeedCard {
  id: string;
  accountId: string;
}

// Places a hold the same way the live path does, including the decision row,
// so the debug panel can clear seeded holds by authorization_id.
async function seedHold(
  card: SeedCard,
  amountCents: number,
  merchant: string,
  placedAt: Date,
): Promise<{ holdId: string; authorizationId: string; amountCents: number; merchant: string }> {
  const authorizationId = `seed_auth_${String(++authSeq).padStart(3, "0")}`;
  const expiresAt = new Date(placedAt.getTime() + HOLD_TTL_MS);
  const [hold] = await db
    .insert(holds)
    .values({
      accountId: card.accountId,
      cardId: card.id,
      authorizationId,
      amountCents,
      merchant,
      placedAt,
      expiresAt,
    })
    .returning();
  await postHoldPlace(db, {
    accountId: card.accountId,
    cardId: card.id,
    holdId: hold.id,
    amountCents,
    memo: merchant,
    at: placedAt,
  });
  await db.insert(authorizationDecisions).values({
    authorizationId,
    approved: true,
    httpStatus: 200,
    responseBody: JSON.stringify({
      approved: true,
      authorization_id: authorizationId,
      hold_id: hold.id,
      amount_cents: amountCents,
      expires_at: expiresAt.toISOString(),
    }),
    createdAt: placedAt,
  });
  return { holdId: hold.id, authorizationId, amountCents, merchant };
}

async function seedCapture(
  card: SeedCard,
  h: { holdId: string; amountCents: number; merchant: string },
  capturedCents: number,
  at: Date,
) {
  await postHoldRelease(db, {
    accountId: card.accountId,
    cardId: card.id,
    holdId: h.holdId,
    amountCents: h.amountCents,
    reason: "captured",
    at,
  });
  await postCapture(db, {
    accountId: card.accountId,
    cardId: card.id,
    holdId: h.holdId,
    amountCents: capturedCents,
    memo: h.merchant,
    at,
  });
  await db.insert(clearings).values({
    processorClearingId: `seed_clr_${String(++clearingSeq).padStart(3, "0")}`,
    holdId: h.holdId,
    capturedCents,
    httpStatus: 200,
    responseBody: JSON.stringify({
      captured: true,
      late_presentment: false,
      hold_id: h.holdId,
      hold_amount_cents: h.amountCents,
      captured_cents: capturedCents,
    }),
    createdAt: at,
  });
}

console.log("wiping existing data");
await db.execute(
  sql`truncate ledger_entries, holds, authorization_decisions, clearings, webhook_log, cards, accounts restart identity cascade`,
);

const [account] = await db
  .insert(accounts)
  .values({ name: "Meridian Labs GmbH", currency: "EUR" })
  .returning();

const [anna, ben, chiara] = await db
  .insert(cards)
  .values([
    {
      accountId: account.id,
      cardholder: "Anna Kowalska",
      last4: "4412",
      perTxLimitCents: 250_000,
      dailyLimitCents: 500_000,
      monthlyLimitCents: 2_500_000,
    },
    {
      accountId: account.id,
      cardholder: "Ben Osei",
      last4: "7830",
      perTxLimitCents: 1_000_000,
      dailyLimitCents: 1_500_000,
      monthlyLimitCents: 4_000_000,
    },
    {
      accountId: account.id,
      cardholder: "Chiara Ricci",
      last4: "2054",
      perTxLimitCents: 150_000,
      dailyLimitCents: 300_000,
      monthlyLimitCents: 1_200_000,
    },
  ])
  .returning();

// Initial funding, then a believable week of activity, oldest first so ledger
// ids line up with chronology.
await postFunding(db, account.id, 5_000_000, "Initial funding - SEPA transfer", daysAgo(9, 9, 12));

// A hold that never cleared: placed 9 days ago, TTL ran out, swept 2 days ago.
const taxi = await seedHold(
  { id: chiara.id, accountId: account.id },
  6_240,
  "FreeNow Berlin",
  daysAgo(9, 22, 41),
);
await postHoldRelease(db, {
  accountId: account.id,
  cardId: chiara.id,
  holdId: taxi.holdId,
  amountCents: taxi.amountCents,
  reason: "expired",
  at: daysAgo(2, 3, 0),
});

const flight = await seedHold(
  { id: anna.id, accountId: account.id },
  124_000,
  "Lufthansa",
  daysAgo(5, 11, 3),
);
await seedCapture({ id: anna.id, accountId: account.id }, flight, 126_240, daysAgo(4, 8, 15)); // capture > hold: checked bag added at the gate

const figma = await seedHold(
  { id: ben.id, accountId: account.id },
  8_999,
  "Figma",
  daysAgo(5, 14, 30),
);
await seedCapture({ id: ben.id, accountId: account.id }, figma, 8_999, daysAgo(4, 14, 2));

const aws = await seedHold(
  { id: ben.id, accountId: account.id },
  34_000,
  "AWS EMEA",
  daysAgo(3, 6, 5),
);
await seedCapture({ id: ben.id, accountId: account.id }, aws, 34_000, daysAgo(2, 6, 18));

await postFunding(db, account.id, 1_000_000, "Top-up - SEPA transfer", daysAgo(2, 9, 30));

const dinner = await seedHold(
  { id: anna.id, accountId: account.id },
  5_720,
  "Ristorante Cibo",
  daysAgo(2, 20, 12),
);
await seedCapture({ id: anna.id, accountId: account.id }, dinner, 5_110, daysAgo(1, 12, 40)); // capture < hold: tip estimate not used

// Active holds so available differs from current on first load.
await seedHold({ id: ben.id, accountId: account.id }, 42_000, "Dell Business", daysAgo(0, 9, 5));
await seedHold(
  { id: ben.id, accountId: account.id },
  199_900,
  "Apple Store Berlin",
  daysAgo(0, 11, 47),
);

const sum = await db.execute(
  sql`select coalesce(sum(amount_cents), 0) as total from ledger_entries`,
);
console.log("seeded. ledger sum (must be 0):", (sum.rows[0] as { total: string }).total);
await pool.end();
