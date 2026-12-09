CREATE TABLE "coop_supply_proposal_items" (
	"proposal_id" uuid NOT NULL,
	"offer_id" uuid NOT NULL,
	"unit_price_won" integer NOT NULL,
	CONSTRAINT "coop_supply_proposal_items_proposal_id_offer_id_pk" PRIMARY KEY("proposal_id","offer_id")
);
--> statement-breakpoint
CREATE TABLE "coop_supply_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_org_id" uuid NOT NULL,
	"cooperative_org_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"request_key" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"min_order_won" integer DEFAULT 0 NOT NULL,
	"shipping_fee_won" integer DEFAULT 0 NOT NULL,
	"free_shipping_over_won" integer,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"ended_at" timestamp with time zone,
	CONSTRAINT "coop_supply_proposals_status_chk" CHECK ("coop_supply_proposals"."status" in ('pending','approved','rejected','withdrawn','ended'))
);
--> statement-breakpoint
CREATE TABLE "cooperative_profile_versions" (
	"org_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"eligibility" text NOT NULL,
	"policy_text" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cooperative_profile_versions_org_id_version_pk" PRIMARY KEY("org_id","version")
);
--> statement-breakpoint
CREATE TABLE "cooperative_profiles" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"intro" text DEFAULT '' NOT NULL,
	"industry" text NOT NULL,
	"region" text NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"eligibility" text DEFAULT '' NOT NULL,
	"policy_text" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"features" jsonb NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "application_answer" text;--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "agreed_version" integer;--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "agreed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cooperative_org_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "supply_proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_fee_won" integer;--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD CONSTRAINT "coop_supply_proposal_items_proposal_id_coop_supply_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."coop_supply_proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD CONSTRAINT "coop_supply_proposal_items_offer_id_supplier_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."supplier_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_supplier_org_id_organizations_id_fk" FOREIGN KEY ("supplier_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_cooperative_org_id_organizations_id_fk" FOREIGN KEY ("cooperative_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_decided_by_auth_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_profile_versions" ADD CONSTRAINT "cooperative_profile_versions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_profile_versions" ADD CONSTRAINT "cooperative_profile_versions_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_profiles" ADD CONSTRAINT "cooperative_profiles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooperative_profiles" ADD CONSTRAINT "cooperative_profiles_updated_by_auth_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coop_supply_items_offer_idx" ON "coop_supply_proposal_items" USING btree ("offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_request_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","request_key","cooperative_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_pending_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_approved_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "coop_supply_proposals_coop_idx" ON "coop_supply_proposals" USING btree ("cooperative_org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "cooperative_profiles_slug_uq" ON "cooperative_profiles" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "cooperative_profiles_search_idx" ON "cooperative_profiles" USING btree ("published","industry","region");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_cooperative_org_id_organizations_id_fk" FOREIGN KEY ("cooperative_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;