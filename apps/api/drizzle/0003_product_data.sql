CREATE TYPE "public"."product_info_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "import_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_info_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"submitted_by" text NOT NULL,
	"channel" text NOT NULL,
	"name" text NOT NULL,
	"barcode" text,
	"payload" jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"status" "product_info_status" DEFAULT 'pending' NOT NULL,
	"product_id" uuid,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"reject_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_org_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_code" text,
	"supply_price_won" integer NOT NULL,
	"stock" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_offers_price_pos" CHECK ("supplier_offers"."supply_price_won" > 0),
	CONSTRAINT "supplier_offers_stock_nonneg" CHECK ("supplier_offers"."stock" is null or "supplier_offers"."stock" >= 0)
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "info" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "info_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_requests" ADD CONSTRAINT "import_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_requests" ADD CONSTRAINT "import_requests_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_info_submissions" ADD CONSTRAINT "product_info_submissions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_info_submissions" ADD CONSTRAINT "product_info_submissions_submitted_by_auth_user_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_info_submissions" ADD CONSTRAINT "product_info_submissions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_info_submissions" ADD CONSTRAINT "product_info_submissions_reviewed_by_auth_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_supplier_org_id_organizations_id_fk" FOREIGN KEY ("supplier_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_offers" ADD CONSTRAINT "supplier_offers_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "import_requests_uq" ON "import_requests" USING btree ("org_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_info_pending_uq" ON "product_info_submissions" USING btree ("org_id","fingerprint") WHERE "product_info_submissions"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "product_info_status_idx" ON "product_info_submissions" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_offers_product_uq" ON "supplier_offers" USING btree ("supplier_org_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_offers_code_uq" ON "supplier_offers" USING btree ("supplier_org_id","supplier_code") WHERE "supplier_offers"."supplier_code" is not null;--> statement-breakpoint
CREATE INDEX "products_name_key_idx" ON "products" USING btree (regexp_replace(lower("name"), '\s+', '', 'g'));