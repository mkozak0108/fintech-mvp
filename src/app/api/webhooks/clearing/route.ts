import { clear } from "@/lib/clearing";
import { clearingWebhookSchema } from "@/lib/schemas";
import { parseSignedWebhook, webhookResponse } from "@/lib/webhook";

export async function POST(req: Request) {
  const parsed = await parseSignedWebhook(req, clearingWebhookSchema);
  if (!parsed.ok) return parsed.response;
  return webhookResponse(await clear(parsed.data));
}
