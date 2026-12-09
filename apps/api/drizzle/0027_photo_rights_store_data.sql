CREATE TABLE "store_data_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"pc_job_id" uuid,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"row_count" integer NOT NULL,
	"item_count" integer NOT NULL,
	"matched_count" integer NOT NULL,
	"replaced_count" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_data_imports_kind_ck" CHECK ("store_data_imports"."kind" in ('sales', 'stock')),
	CONSTRAINT "store_data_imports_source_ck" CHECK ("store_data_imports"."source" in ('excel', 'pc'))
);
--> statement-breakpoint
CREATE TABLE "store_data_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"collect_amount" boolean DEFAULT false NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_sales_daily" (
	"org_id" uuid NOT NULL,
	"day" date NOT NULL,
	"item_key" text NOT NULL,
	"product_id" uuid,
	"barcode" text,
	"name" text,
	"qty" numeric(14, 3) NOT NULL,
	"import_id" uuid NOT NULL,
	"amount_won" bigint,
	CONSTRAINT "store_sales_daily_org_id_day_item_key_pk" PRIMARY KEY("org_id","day","item_key")
);
--> statement-breakpoint
CREATE TABLE "store_stock_snapshots" (
	"org_id" uuid NOT NULL,
	"day" date NOT NULL,
	"item_key" text NOT NULL,
	"product_id" uuid,
	"barcode" text,
	"name" text,
	"qty" numeric(14, 3) NOT NULL,
	"import_id" uuid NOT NULL,
	CONSTRAINT "store_stock_snapshots_org_id_day_item_key_pk" PRIMARY KEY("org_id","day","item_key")
);
--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "rights_confirmed_by" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "rights_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "rights_terms_version" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "copied_from_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "store_data_imports" ADD CONSTRAINT "store_data_imports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_data_imports" ADD CONSTRAINT "store_data_imports_pc_job_id_pc_jobs_id_fk" FOREIGN KEY ("pc_job_id") REFERENCES "public"."pc_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_data_imports" ADD CONSTRAINT "store_data_imports_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_data_settings" ADD CONSTRAINT "store_data_settings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_data_settings" ADD CONSTRAINT "store_data_settings_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sales_daily" ADD CONSTRAINT "store_sales_daily_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sales_daily" ADD CONSTRAINT "store_sales_daily_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sales_daily" ADD CONSTRAINT "store_sales_daily_import_id_store_data_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."store_data_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_stock_snapshots" ADD CONSTRAINT "store_stock_snapshots_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_stock_snapshots" ADD CONSTRAINT "store_stock_snapshots_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_stock_snapshots" ADD CONSTRAINT "store_stock_snapshots_import_id_store_data_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."store_data_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_data_imports_org_idx" ON "store_data_imports" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "store_sales_daily_product_idx" ON "store_sales_daily" USING btree ("org_id","product_id");--> statement-breakpoint
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_rights_confirmed_by_auth_user_id_fk" FOREIGN KEY ("rights_confirmed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;