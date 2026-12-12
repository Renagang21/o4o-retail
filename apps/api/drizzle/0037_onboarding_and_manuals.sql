CREATE TABLE "onboarding_marks" (
	"user_id" text NOT NULL,
	"scope" text NOT NULL,
	"item_key" text NOT NULL,
	"mark" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_marks_user_id_scope_item_key_pk" PRIMARY KEY("user_id","scope","item_key"),
	CONSTRAINT "onboarding_marks_mark_ck" CHECK ("onboarding_marks"."mark" in ('later','na','hidden'))
);
--> statement-breakpoint
CREATE TABLE "program_manuals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"program_name" text NOT NULL,
	"program_version" text DEFAULT '' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"source_note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "onboarding_marks" ADD CONSTRAINT "onboarding_marks_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_manuals" ADD CONSTRAINT "program_manuals_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_manuals" ADD CONSTRAINT "program_manuals_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_manuals" ADD CONSTRAINT "program_manuals_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "program_manuals_org_idx" ON "program_manuals" USING btree ("org_id","updated_at");