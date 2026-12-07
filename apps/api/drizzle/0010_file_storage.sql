ALTER TABLE "trade_document_photos" ALTER COLUMN "bytes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "content_assets" ALTER COLUMN "bytes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "files_purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trade_document_photos" ADD COLUMN "storage_key" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "storage_key" text;--> statement-breakpoint
ALTER TABLE "trade_document_photos" ADD CONSTRAINT "trade_document_photos_file_ck" CHECK ("trade_document_photos"."bytes" is not null or "trade_document_photos"."storage_key" is not null);--> statement-breakpoint
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_file_ck" CHECK ("content_assets"."bytes" is not null or "content_assets"."storage_key" is not null);