import { authorize } from "@/lib/authorize";
import { authorizationWebhookSchema } from "@/lib/schemas";
import { parseSignedWebhook, webhookResponse } from "@/lib/webhook";

// The processor expects an answer inside 2s. Everything on this path is one
// short serializable transaction plus index-backed reads - no queues, no
// cross-service hops. See the README for where this budget actually goes.
export async function POST(req: Request) {
  const parsed = await parseSignedWebhook(req, authorizationWebhookSchema);
  if (!parsed.ok) return parsed.response;
  return webhookResponse(await authorize(parsed.data));
}
