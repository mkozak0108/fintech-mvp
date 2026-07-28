import { eq } from "drizzle-orm";
import { authorizationDecisions, cards, holds } from "@/db/schema";
import { HOLD_TTL_DAYS } from "./config";
import { db } from "./db";
import { balances, cardSpendSince, postHoldPlace, startOfMonth, startOfToday } from "./ledger";
import { isSerializationFailure, isUniqueViolation } from "./pg-errors";
import type { AuthorizationWebhook } from "./schemas";

export interface WebhookResult {
  status: number;
  body: string;
}

// Thrown when our decision insert hit ON CONFLICT DO NOTHING: a concurrent
// request with the same authorization_id committed first. Roll everything back
// and serve the winner's stored response.
class LostIdempotencyRace extends Error {}

const MAX_ATTEMPTS = 8;

async function storedDecision(authorizationId: string): Promise<WebhookResult | null> {
  const [row] = await db
    .select()
    .from(authorizationDecisions)
    .where(eq(authorizationDecisions.authorizationId, authorizationId));
  return row ? { status: row.httpStatus, body: row.responseBody } : null;
}

function declineBody(authorizationId: string, reason: string): string {
  return JSON.stringify({ approved: false, authorization_id: authorizationId, reason });
}

export async function authorize(input: AuthorizationWebhook): Promise<WebhookResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const existing = await storedDecision(input.authorization_id);
    if (existing) return existing;
    try {
      return await decideOnce(input);
    } catch (e) {
      if (e instanceof LostIdempotencyRace || isSerializationFailure(e)) {
        // Serialization failures re-run the whole closure; the idempotency
        // loser re-reads the winner's committed decision on the next pass.
        // Note the fallback SELECT happens in a fresh transaction - inside the
        // aborted one the winner's row may not be visible in our snapshot.
        await new Promise((r) => setTimeout(r, Math.random() * 30 * (attempt + 1)));
        continue;
      }
      if (isUniqueViolation(e, "holds_authorization_id_uq")) {
        await new Promise((r) => setTimeout(r, 20));
        continue;
      }
      throw e;
    }
  }
  throw new Error(`authorization ${input.authorization_id}: retry budget exhausted`);
}

async function decideOnce(input: AuthorizationWebhook): Promise<WebhookResult> {
  return db.transaction(
    async (tx) => {
      const now = new Date();
      let approved = false;
      let body: string;

      const [card] = await tx.select().from(cards).where(eq(cards.id, input.card_id));

      if (!card) {
        body = declineBody(input.authorization_id, "card_not_found");
      } else if (card.status !== "active") {
        body = declineBody(input.authorization_id, "card_frozen");
      } else if (input.amount_cents > card.perTxLimitCents) {
        body = declineBody(input.authorization_id, "per_transaction_limit_exceeded");
      } else {
        const [bal, daySpend, monthSpend] = [
          await balances(tx, card.accountId),
          await cardSpendSince(tx, card.id, startOfToday(now)),
          await cardSpendSince(tx, card.id, startOfMonth(now)),
        ];
        if (daySpend + input.amount_cents > card.dailyLimitCents) {
          body = declineBody(input.authorization_id, "daily_limit_exceeded");
        } else if (monthSpend + input.amount_cents > card.monthlyLimitCents) {
          body = declineBody(input.authorization_id, "monthly_limit_exceeded");
        } else if (input.amount_cents > bal.availableCents) {
          body = declineBody(input.authorization_id, "insufficient_available_funds");
        } else {
          // Overdraft safety rests on this read-check-write running under
          // SERIALIZABLE: two auths that both saw enough available funds
          // cannot both commit; one gets 40001 and re-runs against the truth.
          approved = true;
          const expiresAt = new Date(now.getTime() + HOLD_TTL_DAYS * 24 * 60 * 60 * 1000);
          const [hold] = await tx
            .insert(holds)
            .values({
              accountId: card.accountId,
              cardId: card.id,
              authorizationId: input.authorization_id,
              amountCents: input.amount_cents,
              merchant: input.merchant,
              placedAt: now,
              expiresAt,
            })
            .returning();
          await postHoldPlace(tx, {
            accountId: card.accountId,
            cardId: card.id,
            holdId: hold.id,
            amountCents: input.amount_cents,
            memo: input.merchant,
          });
          body = JSON.stringify({
            approved: true,
            authorization_id: input.authorization_id,
            hold_id: hold.id,
            amount_cents: input.amount_cents,
            expires_at: expiresAt.toISOString(),
          });
        }
      }

      // Claim the authorization_id last, when the response is known, so the
      // decisions table stays append-only. Losing the claim aborts the whole
      // transaction, taking any hold we optimistically placed with it.
      const claimed = await tx
        .insert(authorizationDecisions)
        .values({
          authorizationId: input.authorization_id,
          approved,
          httpStatus: 200,
          responseBody: body,
        })
        .onConflictDoNothing()
        .returning({ authorizationId: authorizationDecisions.authorizationId });
      if (claimed.length === 0) throw new LostIdempotencyRace();

      return { status: 200, body };
    },
    { isolationLevel: "serializable" },
  );
}
