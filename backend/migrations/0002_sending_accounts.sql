CREATE TYPE "public"."account_provider" AS ENUM('gmail', 'google_workspace', 'microsoft', 'zoho', 'custom');--> statement-breakpoint
CREATE TYPE "public"."account_status" AS ENUM('active', 'paused', 'error');--> statement-breakpoint
CREATE TYPE "public"."connection_security" AS ENUM('ssl', 'starttls', 'none');--> statement-breakpoint
CREATE TYPE "public"."plan_id" AS ENUM('trial', 'starter', 'pro', 'business');--> statement-breakpoint
CREATE TABLE "sending_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"from_name" text NOT NULL,
	"email" text NOT NULL,
	"provider" "account_provider" NOT NULL,
	"username" text NOT NULL,
	"password_enc" text NOT NULL,
	"smtp_host" text NOT NULL,
	"smtp_port" integer NOT NULL,
	"smtp_security" "connection_security" NOT NULL,
	"imap_host" text,
	"imap_port" integer,
	"imap_security" "connection_security",
	"daily_limit" integer NOT NULL,
	"status" "account_status" DEFAULT 'active' NOT NULL,
	"last_error" text,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sending_accounts_workspace_email" UNIQUE("workspace_id","email"),
	CONSTRAINT "sending_accounts_email_lowercase" CHECK ("sending_accounts"."email" = lower("sending_accounts"."email")),
	CONSTRAINT "sending_accounts_daily_limit" CHECK ("sending_accounts"."daily_limit" between 1 and 10000)
);
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "plan" "plan_id" DEFAULT 'trial' NOT NULL;--> statement-breakpoint
ALTER TABLE "sending_accounts" ADD CONSTRAINT "sending_accounts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;