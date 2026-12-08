ALTER TABLE "orders" ADD COLUMN "ship_to" jsonb;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "biz_no" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "ceo_name" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "business_hours" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "spec" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "tax_type" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "receipt_url" text;--> statement-breakpoint
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "orders_store_created_idx" ON "orders" USING btree ("store_org_id","created_at");--> statement-breakpoint
CREATE INDEX "store_listings_product_idx" ON "store_listings" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "fundings_supplier_idx" ON "fundings" USING btree ("supplier_org_id","created_at");--> statement-breakpoint
CREATE INDEX "recruitment_applications_recruitment_idx" ON "recruitment_applications" USING btree ("recruitment_id","status");