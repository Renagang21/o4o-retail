-- 0029: 2026-12-09 제거한 기능(QR 통계·협업체 공지 확인 추적·일부 수량 접수)의 남은 표·칸을 지운다.
-- 순서는 docs/operations/DB-CLEANUP-PLAN-V1.md 4장. 실행 전 deploy.yml 이 수동 백업을 만든다.
DROP TABLE "qr_scan_daily" CASCADE;--> statement-breakpoint
DROP TABLE "cooperative_notice_acks" CASCADE;--> statement-breakpoint
ALTER TABLE "cooperative_notices" DROP COLUMN "requires_ack";--> statement-breakpoint
-- 옛 일부 수량 접수가 남긴 '품절로 뺀 줄'(수량 0). 금액 합계는 이미 이 줄을 빼고 계산해 왔으므로 지워도 바뀌지 않는다
DO $$ DECLARE n integer; BEGIN
  SELECT count(*) INTO n FROM "order_items" WHERE "quantity" <= 0;
  RAISE NOTICE '0029: order_items 수량 0 줄 % 건 삭제', n;
END $$;--> statement-breakpoint
DELETE FROM "order_items" WHERE "quantity" <= 0;--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_quantity_positive";--> statement-breakpoint
ALTER TABLE "order_items" DROP COLUMN "requested_quantity";--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN "adjust_note";--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0);
