ALTER TABLE "order_items" DROP CONSTRAINT "order_items_quantity_positive";--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "requested_quantity" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "stock_taken" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "adjust_note" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0 or ("order_items"."quantity" = 0 and "order_items"."requested_quantity" is not null));--> statement-breakpoint
-- 이미 접수된 발주는 예전 방식(재고를 표시한 공급 상품이면 수량만큼 뺐음)으로 뺀 수량을 채운다(접수 뒤 취소 때 되돌릴 양)
UPDATE "order_items" oi SET "stock_taken" = oi."quantity" FROM "orders" o, "supplier_offers" so WHERE o."id" = oi."order_id" AND o."status"::text = 'accepted' AND so."supplier_org_id" = o."supplier_org_id" AND so."product_id" = oi."product_id" AND so."stock" IS NOT NULL;
