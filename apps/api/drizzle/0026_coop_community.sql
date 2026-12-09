CREATE TABLE "public_views_daily" (
	"org_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_key" text NOT NULL,
	"day" date NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "public_views_daily_org_id_target_type_target_key_day_pk" PRIMARY KEY("org_id","target_type","target_key","day"),
	CONSTRAINT "public_views_daily_type_ck" CHECK ("public_views_daily"."target_type" in ('site', 'content'))
);
--> statement-breakpoint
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
CREATE TABLE "community_articles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link_url" text,
	"published_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_articles_kind_ck" CHECK ("community_articles"."kind" in ('notice','news','content','resource'))
);
--> statement-breakpoint
CREATE TABLE "community_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"parent_id" uuid,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_comments_status_ck" CHECK ("community_comments"."status" in ('published','hidden','deleted'))
);
--> statement-breakpoint
CREATE TABLE "community_forum_members" (
	"forum_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_forum_members_forum_id_user_id_pk" PRIMARY KEY("forum_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_forum_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"review_comment" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_forum_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_forum_requests_status_ck" CHECK ("community_forum_requests"."status" in ('pending','approved','rejected')),
	CONSTRAINT "community_forum_requests_kind_ck" CHECK ("community_forum_requests"."kind" in ('open','private'))
);
--> statement-breakpoint
CREATE TABLE "community_forums" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"cooperative_org_id" uuid,
	"owner_user_id" text,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_forums_kind_ck" CHECK ("community_forums"."kind" in ('open','private','coop'))
);
--> statement-breakpoint
CREATE TABLE "community_likes" (
	"post_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_likes_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "community_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"forum_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"type" text DEFAULT 'discussion' NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"like_count" integer DEFAULT 0 NOT NULL,
	"comment_count" integer DEFAULT 0 NOT NULL,
	"last_comment_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_posts_status_ck" CHECK ("community_posts"."status" in ('published','hidden','deleted'))
);
--> statement-breakpoint
CREATE TABLE "community_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"reporter_id" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolution" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_reports_target_ck" CHECK ("community_reports"."target_type" in ('post','comment'))
);
--> statement-breakpoint
ALTER TABLE "public_inquiries" DROP CONSTRAINT "public_inquiries_kind_ck";--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "application_answer" text;--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "agreed_version" integer;--> statement-breakpoint
ALTER TABLE "cooperative_memberships" ADD COLUMN "agreed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cooperative_org_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "supply_proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_fee_won" integer;--> statement-breakpoint
ALTER TABLE "screens" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "draft_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "draft_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "published" jsonb;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "published_by" text;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "previous" jsonb;--> statement-breakpoint
ALTER TABLE "store_sites" ADD COLUMN "previous_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "public_views_daily" ADD CONSTRAINT "public_views_daily_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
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
ALTER TABLE "community_articles" ADD CONSTRAINT "community_articles_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_author_id_auth_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_members" ADD CONSTRAINT "community_forum_members_forum_id_community_forums_id_fk" FOREIGN KEY ("forum_id") REFERENCES "public"."community_forums"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_members" ADD CONSTRAINT "community_forum_members_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_members" ADD CONSTRAINT "community_forum_members_added_by_auth_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_requests" ADD CONSTRAINT "community_forum_requests_requester_id_auth_user_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_requests" ADD CONSTRAINT "community_forum_requests_reviewed_by_auth_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forum_requests" ADD CONSTRAINT "community_forum_requests_created_forum_id_community_forums_id_fk" FOREIGN KEY ("created_forum_id") REFERENCES "public"."community_forums"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forums" ADD CONSTRAINT "community_forums_cooperative_org_id_organizations_id_fk" FOREIGN KEY ("cooperative_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_forums" ADD CONSTRAINT "community_forums_owner_user_id_auth_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_likes" ADD CONSTRAINT "community_likes_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_likes" ADD CONSTRAINT "community_likes_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_forum_id_community_forums_id_fk" FOREIGN KEY ("forum_id") REFERENCES "public"."community_forums"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_author_id_auth_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_reports" ADD CONSTRAINT "community_reports_reporter_id_auth_user_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_reports" ADD CONSTRAINT "community_reports_resolved_by_auth_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coop_supply_items_offer_idx" ON "coop_supply_proposal_items" USING btree ("offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_request_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","request_key","cooperative_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_pending_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_approved_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "coop_supply_proposals_coop_idx" ON "coop_supply_proposals" USING btree ("cooperative_org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "cooperative_profiles_slug_uq" ON "cooperative_profiles" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "cooperative_profiles_search_idx" ON "cooperative_profiles" USING btree ("published","industry","region");--> statement-breakpoint
CREATE INDEX "community_articles_kind_idx" ON "community_articles" USING btree ("kind","published_at");--> statement-breakpoint
CREATE INDEX "community_comments_post_idx" ON "community_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "community_forum_members_user_idx" ON "community_forum_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "community_forum_requests_status_idx" ON "community_forum_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_forums_slug_uq" ON "community_forums" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "community_forums_coop_uq" ON "community_forums" USING btree ("cooperative_org_id");--> statement-breakpoint
CREATE INDEX "community_posts_forum_idx" ON "community_posts" USING btree ("forum_id","status","pinned","created_at");--> statement-breakpoint
CREATE INDEX "community_posts_author_idx" ON "community_posts" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_reports_once_uq" ON "community_reports" USING btree ("target_type","target_id","reporter_id");--> statement-breakpoint
CREATE INDEX "community_reports_status_idx" ON "community_reports" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_cooperative_org_id_organizations_id_fk" FOREIGN KEY ("cooperative_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sites" ADD CONSTRAINT "store_sites_published_by_auth_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_inquiries" ADD CONSTRAINT "public_inquiries_kind_ck" CHECK ("public_inquiries"."kind" in ('store', 'supplier', 'cooperative', 'collaborator', 'homepage', 'partnership', 'other'));