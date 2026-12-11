CREATE TYPE "public"."product_correction_status" AS ENUM('pending', 'applied', 'rejected');--> statement-breakpoint
CREATE TABLE "product_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"fields" jsonb NOT NULL,
	"note" text NOT NULL,
	"status" "product_correction_status" DEFAULT 'pending' NOT NULL,
	"applied_fields" jsonb,
	"resolution" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_corrections" ADD CONSTRAINT "product_corrections_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_corrections" ADD CONSTRAINT "product_corrections_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_corrections" ADD CONSTRAINT "product_corrections_requested_by_auth_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_corrections" ADD CONSTRAINT "product_corrections_resolved_by_auth_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_corrections_pending_uq" ON "product_corrections" USING btree ("org_id","product_id") WHERE "product_corrections"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "product_corrections_status_idx" ON "product_corrections" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "product_corrections_org_idx" ON "product_corrections" USING btree ("org_id","created_at");