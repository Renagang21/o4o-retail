ALTER TABLE "store_messages" DROP CONSTRAINT "store_messages_kind_ck";--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "items" jsonb;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "visit_date" date;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "reservation" text;--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_reservation_ck" CHECK ("store_messages"."reservation" is null or "store_messages"."reservation" in ('requested', 'confirmed', 'completed', 'cancelled'));--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_visit_ck" CHECK (("store_messages"."kind" = 'visit_purchase') = ("store_messages"."reservation" is not null and "store_messages"."items" is not null and "store_messages"."visit_date" is not null));--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_kind_ck" CHECK ("store_messages"."kind" in ('question', 'stock_request', 'visit_purchase'));