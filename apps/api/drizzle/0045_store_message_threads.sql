CREATE TABLE "store_message_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"author" text NOT NULL,
	"author_user_id" text,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_message_entries_author_ck" CHECK ("store_message_entries"."author" in ('customer', 'store')),
	CONSTRAINT "store_message_entries_body_ck" CHECK (char_length("store_message_entries"."body") between 1 and 1000)
);
--> statement-breakpoint
DROP INDEX "store_messages_org_idx";--> statement-breakpoint
DROP INDEX "store_messages_user_idx";--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "kind" text DEFAULT 'question' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "product_name" text;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "last_author" text DEFAULT 'customer' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "last_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "store_message_entries" ADD CONSTRAINT "store_message_entries_message_id_store_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."store_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_message_entries" ADD CONSTRAINT "store_message_entries_author_user_id_auth_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_message_entries_message_idx" ON "store_message_entries" USING btree ("message_id","created_at");--> statement-breakpoint
CREATE INDEX "store_message_entries_author_idx" ON "store_message_entries" USING btree ("author_user_id","created_at");--> statement-breakpoint
CREATE INDEX "store_messages_org_idx" ON "store_messages" USING btree ("org_id","last_at");--> statement-breakpoint
CREATE INDEX "store_messages_user_idx" ON "store_messages" USING btree ("user_id","last_at");--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_kind_ck" CHECK ("store_messages"."kind" in ('question', 'stock_request'));--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_product_ck" CHECK ("store_messages"."product_name" is null or char_length("store_messages"."product_name") between 1 and 100);--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_status_ck" CHECK ("store_messages"."status" in ('open', 'closed'));--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_last_author_ck" CHECK ("store_messages"."last_author" in ('customer', 'store'));--> statement-breakpoint
-- 기존 문의·답변을 대화 글로 옮긴다(답변 열은 0046 에서 지운다).
INSERT INTO "store_message_entries" ("message_id", "author", "author_user_id", "body", "created_at")
  SELECT "id", 'customer', "user_id", "body", "created_at" FROM "store_messages";--> statement-breakpoint
INSERT INTO "store_message_entries" ("message_id", "author", "author_user_id", "body", "created_at")
  SELECT "id", 'store', "replied_by", "reply", "replied_at" FROM "store_messages" WHERE "reply" IS NOT NULL AND "replied_at" IS NOT NULL;--> statement-breakpoint
UPDATE "store_messages" SET
  "last_author" = CASE WHEN "reply" IS NOT NULL THEN 'store' ELSE 'customer' END,
  "last_at" = coalesce("replied_at", "created_at");
