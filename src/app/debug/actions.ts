"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { webhookLog } from "@/db/schema";
import { BASE_URL } from "@/lib/config";
import { db } from "@/lib/db";
import { sweepExpiredHolds } from "@/lib/expiry";
import { fund } from "@/lib/funding";
import { signBody } from "@/lib/hmac";
import { parseEuroInput } from "@/lib/money";
import { getAccount, getLastWebhook } from "@/lib/queries";
import { ROUTES } from "@/lib/routes";

export interface Exchange {
  title: string;
  request: { method: string; url: string; signature?: string; body: string } | null;
  response: { status: number; body: string };
  error?: string;
}

function assertDev() {
  if (process.env.NODE_ENV === "production") throw new Error("debug actions are dev-only");
}

function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

function refreshAll() {
  for (const route of ROUTES) revalidatePath(route.href);
}

// The webhook secret never reaches the browser: the panel posts a plain form,
// and this action signs the payload server-side before hitting our own API.
async function fireWebhook(endpoint: string, payload: unknown): Promise<Exchange> {
  const body = JSON.stringify(payload);
  const signature = signBody(body);
  const url = `${BASE_URL}${endpoint}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": signature },
    body,
  });
  const responseBody = await res.text();
  await db.insert(webhookLog).values({
    endpoint,
    body,
    signature,
    responseStatus: res.status,
    responseBody,
  });
  refreshAll();
  return {
    title: endpoint,
    request: { method: "POST", url, signature, body: pretty(body) },
    response: { status: res.status, body: pretty(responseBody) },
  };
}

export async function fireAuthorization(
  _prev: Exchange | null,
  formData: FormData,
): Promise<Exchange> {
  assertDev();
  const cardId = String(formData.get("card_id") ?? "");
  const amountCents = parseEuroInput(String(formData.get("amount") ?? ""));
  const merchant = String(formData.get("merchant") ?? "").trim() || "Ad-hoc merchant";
  if (!cardId || amountCents === null || amountCents <= 0) {
    return {
      title: "authorization",
      request: null,
      response: { status: 0, body: "" },
      error: "Pick a card and enter a positive amount like 129.90",
    };
  }
  return fireWebhook("/api/webhooks/authorization", {
    authorization_id: `auth_${randomUUID().slice(0, 8)}`,
    card_id: cardId,
    amount_cents: amountCents,
    merchant,
  });
}

export async function fireClearing(_prev: Exchange | null, formData: FormData): Promise<Exchange> {
  assertDev();
  const authorizationId = String(formData.get("authorization_id") ?? "");
  const amountCents = parseEuroInput(String(formData.get("captured") ?? ""));
  if (!authorizationId || amountCents === null || amountCents <= 0) {
    return {
      title: "clearing",
      request: null,
      response: { status: 0, body: "" },
      error: "Pick an active hold and enter the captured amount",
    };
  }
  return fireWebhook("/api/webhooks/clearing", {
    processor_clearing_id: `clr_${randomUUID().slice(0, 8)}`,
    authorization_id: authorizationId,
    captured_cents: amountCents,
  });
}

// Re-sends the stored bytes and signature untouched - the idempotency demo.
// The processor retrying looks exactly like this.
export async function replayLastWebhook(
  _prev: Exchange | null,
  _formData: FormData,
): Promise<Exchange> {
  assertDev();
  const last = await getLastWebhook();
  if (!last) {
    return {
      title: "replay",
      request: null,
      response: { status: 0, body: "" },
      error: "Nothing to replay yet - fire a webhook first",
    };
  }
  const url = `${BASE_URL}${last.endpoint}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": last.signature },
    body: last.body,
  });
  const responseBody = await res.text();
  refreshAll();
  return {
    title: `replay of ${last.endpoint}`,
    request: { method: "POST", url, signature: last.signature, body: pretty(last.body) },
    response: { status: res.status, body: pretty(responseBody) },
  };
}

export async function runExpirySweep(
  _prev: Exchange | null,
  _formData: FormData,
): Promise<Exchange> {
  assertDev();
  const result = await sweepExpiredHolds();
  refreshAll();
  return {
    title: "expiry sweep",
    request: null,
    response: { status: 200, body: JSON.stringify(result, null, 2) },
  };
}

export async function fireFunding(_prev: Exchange | null, formData: FormData): Promise<Exchange> {
  assertDev();
  const account = await getAccount();
  if (!account) {
    return {
      title: "funding",
      request: null,
      response: { status: 0, body: "" },
      error: "No account",
    };
  }
  const amountCents = parseEuroInput(String(formData.get("amount") ?? ""));
  if (amountCents === null) {
    return {
      title: "funding",
      request: null,
      response: { status: 0, body: "" },
      error: "Enter an amount like 5000.00 (zero is accepted and is a no-op)",
    };
  }
  const result = await fund(account.id, amountCents, "Manual top-up (debug panel)");
  refreshAll();
  return {
    title: "funding",
    request: null,
    response: { status: 200, body: JSON.stringify(result, null, 2) },
  };
}
