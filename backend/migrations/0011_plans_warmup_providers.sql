ALTER TYPE "public"."account_provider" ADD VALUE 'outlook';--> statement-breakpoint
ALTER TYPE "public"."account_provider" ADD VALUE 'yahoo';--> statement-breakpoint
ALTER TYPE "public"."plan_id" ADD VALUE 'growth';--> statement-breakpoint
ALTER TYPE "public"."plan_id" ADD VALUE 'max';--> statement-breakpoint
ALTER TABLE "sending_accounts" ADD COLUMN "warmup_started_at" timestamp with time zone;--> statement-breakpoint
-- Bring existing email IDs within the new safe daily limits (Gmail 100, Zoho and other SMTP 200, business email 300).
UPDATE "sending_accounts" SET "daily_limit" = LEAST("daily_limit", CASE "provider" WHEN 'gmail' THEN 100 WHEN 'zoho' THEN 200 WHEN 'custom' THEN 200 ELSE 300 END);
