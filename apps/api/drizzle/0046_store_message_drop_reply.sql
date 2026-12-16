ALTER TABLE "store_messages" DROP CONSTRAINT "store_messages_reply_ck";--> statement-breakpoint
ALTER TABLE "store_messages" DROP CONSTRAINT "store_messages_replied_by_auth_user_id_fk";
--> statement-breakpoint
ALTER TABLE "store_messages" DROP COLUMN "reply";--> statement-breakpoint
ALTER TABLE "store_messages" DROP COLUMN "replied_by";--> statement-breakpoint
ALTER TABLE "store_messages" DROP COLUMN "replied_at";