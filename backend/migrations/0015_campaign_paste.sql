ALTER TABLE "campaign_recipients" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "to_text" text DEFAULT '' NOT NULL;