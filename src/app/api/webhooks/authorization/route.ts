import { authorize } from "@/lib/authorize";
import { verifySignature } from "@/lib/hmac";
import { authorizationWebhookSchema } from "@/lib/schemas";

// The processor expects an answer inside 2s. Everything on this path is one
// short serializable transaction plus index-backed reads - no queues, no
// cross-service hops. See the README for where this budget actually goes.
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
  const parsed = authorizationWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_payload", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const result = await authorize(parsed.data);
  return new Response(result.body, {
    status: result.status,
    headers: { "content-type": "application/json" },
  });
}
