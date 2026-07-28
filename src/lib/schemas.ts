import { z } from "zod";

export const authorizationWebhookSchema = z.object({
  authorization_id: z.string().min(1).max(120),
  card_id: z.uuid(),
  amount_cents: z.number().int().positive(),
  merchant: z.string().min(1).max(200),
});

export type AuthorizationWebhook = z.infer<typeof authorizationWebhookSchema>;

export const clearingWebhookSchema = z.object({
  processor_clearing_id: z.string().min(1).max(120),
  authorization_id: z.string().min(1).max(120),
  captured_cents: z.number().int().positive(),
});

export type ClearingWebhook = z.infer<typeof clearingWebhookSchema>;
