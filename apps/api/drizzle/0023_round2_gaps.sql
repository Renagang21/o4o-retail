CREATE TABLE "creator_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"message" text NOT NULL,
	"participation_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "min_order_won" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "order_note" text;--> statement-breakpoint
ALTER TABLE "creator_notices" ADD CONSTRAINT "creator_notices_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_notices" ADD CONSTRAINT "creator_notices_participation_id_campaign_participations_id_fk" FOREIGN KEY ("participation_id") REFERENCES "public"."campaign_participations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_notices_user_idx" ON "creator_notices" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "qr_codes_content_idx" ON "qr_codes" USING btree ("content_id");