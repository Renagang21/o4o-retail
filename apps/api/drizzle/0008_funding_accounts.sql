CREATE TYPE "public"."funding_account_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "funding_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"funding_id" uuid NOT NULL,
	"bank_name" text NOT NULL,
	"account_number" text NOT NULL,
	"account_holder" text NOT NULL,
	"payee_name" text NOT NULL,
	"payee_biz_no" text,
	"payee_relation" text DEFAULT '' NOT NULL,
	"change_reason" text DEFAULT '' NOT NULL,
	"status" "funding_account_status" DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "funding_notice_acks" (
	"notice_id" uuid NOT NULL,
	"store_org_id" uuid NOT NULL,
	"acked_by" text NOT NULL,
	"acked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "funding_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"funding_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "funding_accounts" ADD CONSTRAINT "funding_accounts_funding_id_fundings_id_fk" FOREIGN KEY ("funding_id") REFERENCES "public"."fundings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_accounts" ADD CONSTRAINT "funding_accounts_reviewed_by_auth_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_accounts" ADD CONSTRAINT "funding_accounts_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_notice_acks" ADD CONSTRAINT "funding_notice_acks_notice_id_funding_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."funding_notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_notice_acks" ADD CONSTRAINT "funding_notice_acks_store_org_id_organizations_id_fk" FOREIGN KEY ("store_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_notice_acks" ADD CONSTRAINT "funding_notice_acks_acked_by_auth_user_id_fk" FOREIGN KEY ("acked_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_notices" ADD CONSTRAINT "funding_notices_funding_id_fundings_id_fk" FOREIGN KEY ("funding_id") REFERENCES "public"."fundings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_notices" ADD CONSTRAINT "funding_notices_account_id_funding_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."funding_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "funding_accounts_funding_idx" ON "funding_accounts" USING btree ("funding_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "funding_accounts_pending_uq" ON "funding_accounts" USING btree ("funding_id") WHERE "funding_accounts"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "funding_notice_acks_uq" ON "funding_notice_acks" USING btree ("notice_id","store_org_id");--> statement-breakpoint
CREATE INDEX "funding_notices_funding_idx" ON "funding_notices" USING btree ("funding_id","created_at");