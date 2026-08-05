import type { z } from "zod";
import { verifySignature } from "./hmac";

type ParseResult<T> = { ok: true; data: T } | { ok: false; response: Response };

// Shared entry gate for all processor webhooks: verify the HMAC over the raw
// bytes first, only then parse and validate. Both failure responses are
// deliberately identical across endpoints.
export async function parseSignedWebhook<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<ParseResult<z.infer<S>>> {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-signature"))) {
    return { ok: false, response: Response.json({ error: "invalid_signature" }, { status: 401 }) };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { ok: false, response: Response.json({ error: "malformed_json" }, { status: 400 }) };
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      response: Response.json(
        { error: "invalid_payload", issues: parsed.error.issues },
        { status: 400 },
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

export function webhookResponse(result: { status: number; body: string }): Response {
  return new Response(result.body, {
    status: result.status,
    headers: { "content-type": "application/json" },
  });
}
