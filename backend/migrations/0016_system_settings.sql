CREATE TABLE "app_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "campaign_accounts_account_idx" ON "campaign_accounts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "campaign_recipients_queue_idx" ON "campaign_recipients" USING btree ("campaign_id","next_attempt_at","position") WHERE "campaign_recipients"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "campaign_recipients_sent_idx" ON "campaign_recipients" USING btree ("sent_at");--> statement-breakpoint
CREATE INDEX "campaign_recipients_ws_sent_idx" ON "campaign_recipients" USING btree ("workspace_id","sent_at");--> statement-breakpoint
CREATE INDEX "events_created_idx" ON "events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "inbox_messages_sent_idx" ON "inbox_messages" USING btree ("sent_at");