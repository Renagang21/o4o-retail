ALTER TABLE "community_posts" DROP CONSTRAINT "community_posts_status_ck";--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_status_ck" CHECK ("community_posts"."status" in ('draft','published','hidden','deleted'));