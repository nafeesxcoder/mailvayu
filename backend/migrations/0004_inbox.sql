CREATE TYPE "public"."lead_status" AS ENUM('interested', 'meeting', 'not_interested', 'not_now');--> statement-breakpoint
CREATE TYPE "public"."mail_folder" AS ENUM('inbox', 'spam', 'sent');--> statement-breakpoint
CREATE TABLE "imap_state" (
	"account_id" uuid NOT NULL,
	"folder" "mail_folder" NOT NULL,
	"uid_validity" text NOT NULL,
	"last_uid" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "imap_state_account_id_folder_pk" PRIMARY KEY("account_id","folder")
);
--> statement-breakpoint
CREATE TABLE "inbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"folder" "mail_folder" NOT NULL,
	"uid" integer,
	"message_id" text,
	"in_reply_to" text,
	"refs" text,
	"from_name" text DEFAULT '' NOT NULL,
	"from_email" text DEFAULT '' NOT NULL,
	"to_email" text DEFAULT '' NOT NULL,
	"counterpart" text NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"html" text,
	"sent_at" timestamp with time zone NOT NULL,
	"seen" boolean DEFAULT false NOT NULL,
	"recipient_id" uuid,
	"is_bounce" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_messages_uid" UNIQUE("account_id","folder","uid")
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"workspace_id" uuid NOT NULL,
	"email" text NOT NULL,
	"status" "lead_status" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leads_workspace_id_email_pk" PRIMARY KEY("workspace_id","email")
);
--> statement-breakpoint
ALTER TABLE "sending_accounts" ADD COLUMN "imap_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sending_accounts" ADD COLUMN "imap_error" text;--> statement-breakpoint
ALTER TABLE "imap_state" ADD CONSTRAINT "imap_state_account_id_sending_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sending_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_account_id_sending_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sending_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_recipient_id_campaign_recipients_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."campaign_recipients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inbox_messages_list_idx" ON "inbox_messages" USING btree ("workspace_id","sent_at");--> statement-breakpoint
CREATE INDEX "inbox_messages_thread_idx" ON "inbox_messages" USING btree ("account_id","counterpart","sent_at");