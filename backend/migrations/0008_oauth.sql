CREATE TYPE "public"."auth_type" AS ENUM('password', 'oauth');--> statement-breakpoint
ALTER TABLE "sending_accounts" ADD COLUMN "auth_type" "auth_type" DEFAULT 'password' NOT NULL;