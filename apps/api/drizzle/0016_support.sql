CREATE TABLE "cooperative_notice_acks" (
	"notice_id" uuid NOT NULL,
	"store_org_id" uuid NOT NULL,
	"ack_by" text NOT NULL,
	"ack_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cooperative_notice_acks_notice_id_store_org_id_pk" PRIMARY KEY("notice_id","store_org_id")
);
--> statement-breakpoint
CREATE TABLE "cooperative_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cooperative_org_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"requires_ack" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"org_id" uuid,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"answer" text,
	"answered_by" text,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inquiries_category_ck" CHECK ("inquiries"."category" in ('question', 'improvement', 'error', 'withdrawal')),
	CONSTRAINT "inquiries_status_ck" CHECK ("inquiries"."status" in ('open', 'answered', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "cooperative_notice_acks" ADD CONSTRAINT "cooperative_notice_acks_notice_id_cooperative_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."cooperative_notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_notice_acks" ADD CONSTRAINT "cooperative_notice_acks_store_org_id_organizations_id_fk" FOREIGN KEY ("store_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_notice_acks" ADD CONSTRAINT "cooperative_notice_acks_ack_by_auth_user_id_fk" FOREIGN KEY ("ack_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_notices" ADD CONSTRAINT "cooperative_notices_cooperative_org_id_organizations_id_fk" FOREIGN KEY ("cooperative_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_notices" ADD CONSTRAINT "cooperative_notices_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_answered_by_auth_user_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coop_notices_coop_created_idx" ON "cooperative_notices" USING btree ("cooperative_org_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_status_created_idx" ON "inquiries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_user_idx" ON "inquiries" USING btree ("user_id","created_at");