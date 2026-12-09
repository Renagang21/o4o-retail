ALTER TABLE "content_assets" ADD COLUMN "rights_confirmed_by" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "rights_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "rights_terms_version" text;--> statement-breakpoint
ALTER TABLE "content_assets" ADD COLUMN "copied_from_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "content_assets" ADD CONSTRAINT "content_assets_rights_confirmed_by_auth_user_id_fk" FOREIGN KEY ("rights_confirmed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;