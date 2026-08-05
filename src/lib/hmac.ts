import { createHmac, timingSafeEqual } from "node:crypto";
import { WEBHOOK_SECRET } from "./config";

export function signBody(rawBody: string, secret: string = WEBHOOK_SECRET): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function verifySignature(
  rawBody: string,
  signature: string | null,
  secret: string = WEBHOOK_SECRET,
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(signBody(rawBody, secret), "utf8");
  const given = Buffer.from(signature, "utf8");
  if (expected.length !== given.length) return false;
  return timingSafeEqual(expected, given);
}
