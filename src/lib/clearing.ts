import { and, eq } from "drizzle-orm";
import { clearings, holds, ledgerEntries } from "@/db/schema";
import type { WebhookResult } from "./authorize";
import { db } from "./db";
import { postCapture, postHoldRelease } from "./ledger";
import { isSerializationFailure, isUniqueViolation, pgCode } from "./pg-errors";
import type { ClearingWebhook } from "./schemas";

class LostIdempotencyRace extends Error {}

const MAX_ATTEMPTS = 8;

async function storedClearing(processorClearingId: string): Promise<WebhookResult | null> {
  const [row] = await db
    .select()
    .from(clearings)
    .where(eq(clearings.processorClearingId, processorClearingId));
  return row ? { status: row.httpStatus, body: row.responseBody } : null;
}

export async function clear(input: ClearingWebhook): Promise<WebhookResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const existing = await storedClearing(input.processor_clearing_id);
    if (existing) return existing;
    try {
      return await clearOnce(input);
    } catch (e) {
      // one_release_per_hold violation: expiry (or a rival clearing) resolved
      // the hold between our read and our write. Re-read to see what won and
      // take the other branch - this is the whole race, settled by one index.
      if (
        isUniqueViolation(e, "one_release_per_hold") ||
        e instanceof LostIdempotencyRace ||
        pgCode(e) === "23505" ||
        isSerializationFailure(e)
      ) {
        await new Promise((r) => setTimeout(r, Math.random() * 30 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
  throw new Error(`clearing ${input.processor_clearing_id}: retry budget exhausted`);
}

async function clearOnce(input: ClearingWebhook): Promise<WebhookResult> {
  return db.transaction(async (tx) => {
    const [hold] = await tx
      .select()
      .from(holds)
      .where(eq(holds.authorizationId, input.authorization_id));

    // Not stored: if the authorization webhook is still in flight, a retry of
    // this clearing must be able to succeed later.
    if (!hold) {
      return {
        status: 404,
        body: JSON.stringify({
          error: "unknown_authorization",
          authorization_id: input.authorization_id,
        }),
      };
    }

    const [release] = await tx
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.entryType, "hold_release"), eq(ledgerEntries.holdId, hold.id)));

    let status: number;
    let body: string;

    if (release && release.memo === "captured") {
      // A different clearing already captured this hold.
      status = 409;
      body = JSON.stringify({ error: "hold_already_captured", hold_id: hold.id });
    } else if (release && release.memo === "expired") {
      // Late presentment: the hold expired but the network debt is real, so
      // the capture is honored against the current balance with no release.
      await postCapture(tx, {
        accountId: hold.accountId,
        cardId: hold.cardId,
        holdId: hold.id,
        amountCents: input.captured_cents,
        memo: hold.merchant,
      });
      status = 200;
      body = JSON.stringify({
        captured: true,
        late_presentment: true,
        hold_id: hold.id,
        captured_cents: input.captured_cents,
      });
    } else {
      // Normal path: release the full hold, capture the actual amount, which
      // may be higher or lower than what was authorized. The release insert is
      // the once-only gate (one_release_per_hold).
      await postHoldRelease(tx, {
        accountId: hold.accountId,
        cardId: hold.cardId,
        holdId: hold.id,
        amountCents: hold.amountCents,
        reason: "captured",
      });
      await postCapture(tx, {
        accountId: hold.accountId,
        cardId: hold.cardId,
        holdId: hold.id,
        amountCents: input.captured_cents,
        memo: hold.merchant,
      });
      status = 200;
      body = JSON.stringify({
        captured: true,
        late_presentment: false,
        hold_id: hold.id,
        hold_amount_cents: hold.amountCents,
        captured_cents: input.captured_cents,
      });
    }

    const claimed = await tx
      .insert(clearings)
      .values({
        processorClearingId: input.processor_clearing_id,
        holdId: hold.id,
        capturedCents: input.captured_cents,
        httpStatus: status,
        responseBody: body,
      })
      .onConflictDoNothing()
      .returning({ processorClearingId: clearings.processorClearingId });
    if (claimed.length === 0) throw new LostIdempotencyRace();

    return { status, body };
  });
}
