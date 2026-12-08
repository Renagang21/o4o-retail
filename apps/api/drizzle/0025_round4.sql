CREATE TABLE "user_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"org_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_quantity_positive";--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "requested_quantity" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "stock_taken" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "adjust_note" text;--> statement-breakpoint
-- 이미 접수된 발주는 예전 방식(재고를 표시한 공급 상품이면 수량만큼 뺐음)으로 뺀 수량을 채운다(접수 뒤 취소 때 되돌릴 양)
UPDATE "order_items" oi SET "stock_taken" = oi."quantity" FROM "orders" o, "supplier_offers" so WHERE o."id" = oi."order_id" AND o."status"::text = 'accepted' AND so."supplier_org_id" = o."supplier_org_id" AND so."product_id" = oi."product_id" AND so."stock" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user_notices" ADD CONSTRAINT "user_notices_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notices" ADD CONSTRAINT "user_notices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_notices_user_idx" ON "user_notices" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0 or ("order_items"."quantity" = 0 and "order_items"."requested_quantity" is not null));