CREATE TYPE "public"."application_status" AS ENUM('pending', 'approved', 'rejected', 'cancelled', 'terminated');--> statement-breakpoint
CREATE TYPE "public"."campaign_fulfillment" AS ENUM('shipping', 'visit', 'none');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('draft', 'open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."campaign_type" AS ENUM('post', 'ugc');--> statement-breakpoint
CREATE TYPE "public"."funding_entry_kind" AS ENUM('deposit', 'refund');--> statement-breakpoint
CREATE TYPE "public"."funding_status" AS ENUM('draft', 'submitted', 'recruiting', 'development', 'closed');--> statement-breakpoint
CREATE TYPE "public"."participation_status" AS ENUM('applied', 'selected', 'rejected', 'withdrawn', 'delivered', 'revision_requested', 'accepted');--> statement-breakpoint
CREATE TYPE "public"."recruitment_status" AS ENUM('recruiting', 'closed');--> statement-breakpoint
CREATE TABLE "campaign_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"participation_id" uuid NOT NULL,
	"sender_role" text NOT NULL,
	"sender_user_id" text,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_messages_role_ck" CHECK ("campaign_messages"."sender_role" in ('supplier', 'creator'))
);
--> statement-breakpoint
CREATE TABLE "campaign_participations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"status" "participation_status" DEFAULT 'applied' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"due_at" timestamp with time zone,
	"delivery_links" jsonb,
	"delivery_note" text,
	"review_note" text,
	"imported_content_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_org_id" uuid NOT NULL,
	"product_id" uuid,
	"status" "campaign_status" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title" text NOT NULL,
	"type" "campaign_type" NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"deliverable" text NOT NULL,
	"headcount" integer NOT NULL,
	"recruit_days" integer NOT NULL,
	"delivery_days" integer NOT NULL,
	"fulfillment" "campaign_fulfillment" NOT NULL,
	"reward_text" text NOT NULL,
	"conditions" text DEFAULT '' NOT NULL,
	"opened_at" timestamp with time zone,
	"recruit_ends_at" timestamp with time zone,
	"extended" boolean DEFAULT false NOT NULL,
	"hidden_at" timestamp with time zone,
	"hidden_reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"channels" jsonb NOT NULL,
	"work_links" jsonb NOT NULL,
	"self_metrics" text DEFAULT '' NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "funding_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"participant_id" uuid NOT NULL,
	"kind" "funding_entry_kind" NOT NULL,
	"amount_won" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"request_id" uuid NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "funding_entries_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "funding_entries_amount_ck" CHECK ("funding_entries"."amount_won" > 0)
);
--> statement-breakpoint
CREATE TABLE "funding_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"funding_id" uuid NOT NULL,
	"store_org_id" uuid NOT NULL,
	"pledge_won" integer NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"joined_by" text NOT NULL,
	"agreed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fundings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_org_id" uuid NOT NULL,
	"product_id" uuid,
	"status" "funding_status" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"target_amount_won" integer NOT NULL,
	"min_pledge_won" integer NOT NULL,
	"max_participants" integer NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"reward_text" text DEFAULT '' NOT NULL,
	"operator_note" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fundings_dates_ck" CHECK ("fundings"."ends_on" >= "fundings"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "recruitment_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recruitment_id" uuid NOT NULL,
	"store_org_id" uuid NOT NULL,
	"status" "application_status" DEFAULT 'pending' NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"decision_reason" text,
	"applied_by" text NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recruitments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_org_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"supply_price_won" integer NOT NULL,
	"consumer_price_won" integer,
	"conditions" text DEFAULT '' NOT NULL,
	"status" "recruitment_status" DEFAULT 'recruiting' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_messages" ADD CONSTRAINT "campaign_messages_participation_id_campaign_participations_id_fk" FOREIGN KEY ("participation_id") REFERENCES "public"."campaign_participations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_messages" ADD CONSTRAINT "campaign_messages_sender_user_id_auth_user_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_participations" ADD CONSTRAINT "campaign_participations_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_participations" ADD CONSTRAINT "campaign_participations_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_supplier_org_id_organizations_id_fk" FOREIGN KEY ("supplier_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_entries" ADD CONSTRAINT "funding_entries_participant_id_funding_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."funding_participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_entries" ADD CONSTRAINT "funding_entries_recorded_by_auth_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_participants" ADD CONSTRAINT "funding_participants_funding_id_fundings_id_fk" FOREIGN KEY ("funding_id") REFERENCES "public"."fundings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_participants" ADD CONSTRAINT "funding_participants_store_org_id_organizations_id_fk" FOREIGN KEY ("store_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_participants" ADD CONSTRAINT "funding_participants_joined_by_auth_user_id_fk" FOREIGN KEY ("joined_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fundings" ADD CONSTRAINT "fundings_supplier_org_id_organizations_id_fk" FOREIGN KEY ("supplier_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fundings" ADD CONSTRAINT "fundings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fundings" ADD CONSTRAINT "fundings_decided_by_auth_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fundings" ADD CONSTRAINT "fundings_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_recruitment_id_recruitments_id_fk" FOREIGN KEY ("recruitment_id") REFERENCES "public"."recruitments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_store_org_id_organizations_id_fk" FOREIGN KEY ("store_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_applied_by_auth_user_id_fk" FOREIGN KEY ("applied_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitment_applications" ADD CONSTRAINT "recruitment_applications_decided_by_auth_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitments" ADD CONSTRAINT "recruitments_supplier_org_id_organizations_id_fk" FOREIGN KEY ("supplier_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitments" ADD CONSTRAINT "recruitments_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruitments" ADD CONSTRAINT "recruitments_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_messages_participation_idx" ON "campaign_messages" USING btree ("participation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_participations_uq" ON "campaign_participations" USING btree ("campaign_id","user_id");--> statement-breakpoint
CREATE INDEX "campaign_participations_user_idx" ON "campaign_participations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "campaigns_status_idx" ON "campaigns" USING btree ("status","recruit_ends_at");--> statement-breakpoint
CREATE INDEX "campaigns_supplier_idx" ON "campaigns" USING btree ("supplier_org_id");--> statement-breakpoint
CREATE INDEX "funding_entries_participant_idx" ON "funding_entries" USING btree ("participant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "funding_participants_active_uq" ON "funding_participants" USING btree ("funding_id","store_org_id") WHERE "funding_participants"."withdrawn_at" is null;--> statement-breakpoint
CREATE INDEX "funding_participants_store_idx" ON "funding_participants" USING btree ("store_org_id");--> statement-breakpoint
CREATE INDEX "fundings_status_idx" ON "fundings" USING btree ("status","ends_on");--> statement-breakpoint
CREATE UNIQUE INDEX "recruitment_applications_active_uq" ON "recruitment_applications" USING btree ("recruitment_id","store_org_id") WHERE "recruitment_applications"."status" in ('pending', 'approved');--> statement-breakpoint
CREATE INDEX "recruitment_applications_store_idx" ON "recruitment_applications" USING btree ("store_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recruitments_supplier_product_uq" ON "recruitments" USING btree ("supplier_org_id","product_id");--> statement-breakpoint
CREATE INDEX "recruitments_status_idx" ON "recruitments" USING btree ("status","updated_at");