CREATE TABLE "store_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"reply" text,
	"replied_by" text,
	"replied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_messages_body_ck" CHECK (char_length("store_messages"."body") between 1 and 1000),
	CONSTRAINT "store_messages_reply_ck" CHECK ("store_messages"."reply" is null or char_length("store_messages"."reply") between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_replied_by_auth_user_id_fk" FOREIGN KEY ("replied_by") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_messages_org_idx" ON "store_messages" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "store_messages_user_idx" ON "store_messages" USING btree ("user_id","created_at");