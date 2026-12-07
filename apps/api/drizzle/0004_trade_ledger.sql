CREATE TYPE "public"."trade_document_state" AS ENUM('draft', 'confirmed', 'duplicate');--> statement-breakpoint
CREATE TYPE "public"."trade_document_type" AS ENUM('purchase', 'return');--> statement-breakpoint
CREATE TABLE "trade_document_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"page" integer NOT NULL,
	"sha256" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replaced_at" timestamp with time zone,
	CONSTRAINT "trade_document_photos_page_ck" CHECK ("trade_document_photos"."page" between 1 and 8)
);
--> statement-breakpoint
CREATE TABLE "trade_document_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"revision" text NOT NULL,
	"document" jsonb NOT NULL,
	"photo_hashes" jsonb NOT NULL,
	"channel" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trade_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"state" "trade_document_state" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"revision" text NOT NULL,
	"document" jsonb NOT NULL,
	"document_type" "trade_document_type" NOT NULL,
	"seller_name" text,
	"issued_on" date,
	"line_total" numeric(20, 6),
	"document_fingerprint" text,
	"content_fingerprint" text NOT NULL,
	"links" jsonb,
	"duplicate_of_id" uuid,
	"duplicate_reason" text,
	"missing_original_acknowledged" boolean DEFAULT false NOT NULL,
	"channel" text NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trade_document_photos" ADD CONSTRAINT "trade_document_photos_document_id_trade_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."trade_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_document_photos" ADD CONSTRAINT "trade_document_photos_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_document_photos" ADD CONSTRAINT "trade_document_photos_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_document_revisions" ADD CONSTRAINT "trade_document_revisions_document_id_trade_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."trade_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_document_revisions" ADD CONSTRAINT "trade_document_revisions_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD CONSTRAINT "trade_documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD CONSTRAINT "trade_documents_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD CONSTRAINT "trade_documents_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_documents" ADD CONSTRAINT "trade_documents_confirmed_by_auth_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trade_document_photos_page_uq" ON "trade_document_photos" USING btree ("document_id","page") WHERE "trade_document_photos"."replaced_at" is null;--> statement-breakpoint
CREATE INDEX "trade_document_photos_hash_idx" ON "trade_document_photos" USING btree ("org_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "trade_document_revisions_uq" ON "trade_document_revisions" USING btree ("document_id","version");--> statement-breakpoint
CREATE INDEX "trade_documents_org_idx" ON "trade_documents" USING btree ("org_id","state","issued_on");--> statement-breakpoint
CREATE INDEX "trade_documents_doc_fp_idx" ON "trade_documents" USING btree ("org_id","document_fingerprint");--> statement-breakpoint
CREATE INDEX "trade_documents_content_fp_idx" ON "trade_documents" USING btree ("org_id","content_fingerprint");