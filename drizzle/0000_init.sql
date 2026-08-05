CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "authorization_decisions" (
	"authorization_id" text PRIMARY KEY NOT NULL,
	"approved" boolean NOT NULL,
	"http_status" integer NOT NULL,
	"response_body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"cardholder" text NOT NULL,
	"last4" text NOT NULL,
	"per_tx_limit_cents" bigint NOT NULL,
	"daily_limit_cents" bigint NOT NULL,
	"monthly_limit_cents" bigint NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clearings" (
	"processor_clearing_id" text PRIMARY KEY NOT NULL,
	"hold_id" uuid NOT NULL,
	"captured_cents" bigint NOT NULL,
	"http_status" integer NOT NULL,
	"response_body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"authorization_id" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"merchant" text NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "holds_amount_positive" CHECK ("holds"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ledger_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"account_ref" text NOT NULL,
	"entry_type" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"hold_id" uuid,
	"card_id" uuid,
	"counterparty_entry_id" bigint,
	"memo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_amount_nonzero" CHECK ("ledger_entries"."amount_cents" <> 0),
	CONSTRAINT "ledger_hold_id_on_real_side_only" CHECK ("ledger_entries"."hold_id" IS NULL OR "ledger_entries"."account_ref" LIKE 'ACCOUNT:%')
);
--> statement-breakpoint
CREATE TABLE "webhook_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "webhook_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"endpoint" text NOT NULL,
	"body" text NOT NULL,
	"signature" text NOT NULL,
	"response_status" integer NOT NULL,
	"response_body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cards" ADD CONSTRAINT "cards_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holds" ADD CONSTRAINT "holds_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holds" ADD CONSTRAINT "holds_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "holds_authorization_id_uq" ON "holds" USING btree ("authorization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_release_per_hold" ON "ledger_entries" USING btree ("hold_id") WHERE "ledger_entries"."entry_type" = 'hold_release';--> statement-breakpoint
CREATE INDEX "ledger_account_ref_idx" ON "ledger_entries" USING btree ("account_ref","created_at");--> statement-breakpoint
CREATE INDEX "ledger_card_idx" ON "ledger_entries" USING btree ("card_id","created_at");--> statement-breakpoint
CREATE INDEX "ledger_hold_idx" ON "ledger_entries" USING btree ("hold_id");
