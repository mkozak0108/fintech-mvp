import { clear } from "@/lib/clearing";
import { verifySignature } from "@/lib/hmac";
import { clearingWebhookSchema } from "@/lib/schemas";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-signature"))) {
    return Response.json({ error: "invalid_signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return Response.json({ error: "malformed_json" }, { status: 400 });
  }
  const parsed = clearingWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_payload", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const result = await clear(parsed.data);
  return new Response(result.body, {
    status: result.status,
    headers: { "content-type": "application/json" },
  });
}
