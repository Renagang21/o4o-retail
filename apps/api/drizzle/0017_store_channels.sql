CREATE TABLE "consult_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"screen_id" uuid,
	"topic" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"done_by" text,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consult_requests_topic_ck" CHECK ("consult_requests"."topic" in ('find', 'ask', 'checkout', 'other')),
	CONSTRAINT "consult_requests_status_ck" CHECK ("consult_requests"."status" in ('open', 'done'))
);
--> statement-breakpoint
CREATE TABLE "product_guides" (
	"store_org_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"lang" text NOT NULL,
	"body" text NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_guides_store_org_id_product_id_lang_pk" PRIMARY KEY("store_org_id","product_id","lang"),
	CONSTRAINT "product_guides_lang_ck" CHECK ("product_guides"."lang" in ('ko', 'en', 'zh', 'ja', 'vi'))
);
--> statement-breakpoint
ALTER TABLE "store_listings" ADD COLUMN "video_url" text;--> statement-breakpoint
ALTER TABLE "screens" ADD COLUMN "consult_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "consult_requests" ADD CONSTRAINT "consult_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consult_requests" ADD CONSTRAINT "consult_requests_screen_id_screens_id_fk" FOREIGN KEY ("screen_id") REFERENCES "public"."screens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consult_requests" ADD CONSTRAINT "consult_requests_done_by_auth_user_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_guides" ADD CONSTRAINT "product_guides_store_org_id_organizations_id_fk" FOREIGN KEY ("store_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_guides" ADD CONSTRAINT "product_guides_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_guides" ADD CONSTRAINT "product_guides_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consult_requests_org_status_idx" ON "consult_requests" USING btree ("org_id","status","created_at");