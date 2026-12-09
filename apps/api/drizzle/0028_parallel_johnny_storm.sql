CREATE TABLE "operator_kakao_connections" (
	"user_id" text PRIMARY KEY NOT NULL,
	"credential_cipher" text,
	"problem" text,
	"sent_day" text,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"last_sent_at" timestamp with time zone,
	"last_error" text,
	"connected_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_alert_state" (
	"key" text PRIMARY KEY NOT NULL,
	"signature" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "qr_scan_daily" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cooperative_notice_acks" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "qr_scan_daily" CASCADE;--> statement-breakpoint
DROP TABLE "cooperative_notice_acks" CASCADE;--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_quantity_positive";--> statement-breakpoint
DROP INDEX "coop_supply_proposals_pending_uq";--> statement-breakpoint
DROP INDEX "coop_supply_proposals_approved_uq";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "store_purposes" text[];--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "commercial_use" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "attribution_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "content_items" ADD COLUMN "attribution_text" text;--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD COLUMN "total_limit" integer;--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD COLUMN "per_store_limit" integer;--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD COLUMN "per_order_limit" integer;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD COLUMN "kind" text DEFAULT 'regular' NOT NULL;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD COLUMN "event_starts_on" date;--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD COLUMN "event_ends_on" date;--> statement-breakpoint
ALTER TABLE "cooperative_profiles" ADD COLUMN "collab_type" text DEFAULT 'cooperative' NOT NULL;--> statement-breakpoint
ALTER TABLE "operator_kakao_connections" ADD CONSTRAINT "operator_kakao_connections_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_pending_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'pending' and "coop_supply_proposals"."kind" = 'regular';--> statement-breakpoint
CREATE UNIQUE INDEX "coop_supply_proposals_approved_uq" ON "coop_supply_proposals" USING btree ("supplier_org_id","cooperative_org_id") WHERE "coop_supply_proposals"."status" = 'approved' and "coop_supply_proposals"."kind" = 'regular';--> statement-breakpoint
ALTER TABLE "order_items" DROP COLUMN "requested_quantity";--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN "adjust_note";--> statement-breakpoint
ALTER TABLE "cooperative_notices" DROP COLUMN "requires_ack";--> statement-breakpoint
-- 일부 수량 접수 제거: 예전에 0개로 접수된 품목 행은 지운다(발주 금액은 접수 때 이미 다시 계산됨)
DELETE FROM "order_items" WHERE "quantity" <= 0;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "coop_supply_proposal_items" ADD CONSTRAINT "coop_supply_items_limits_chk" CHECK (coalesce("coop_supply_proposal_items"."total_limit", 1) > 0 and coalesce("coop_supply_proposal_items"."per_store_limit", 1) > 0 and coalesce("coop_supply_proposal_items"."per_order_limit", 1) > 0);--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_kind_chk" CHECK ("coop_supply_proposals"."kind" in ('regular','event'));--> statement-breakpoint
ALTER TABLE "coop_supply_proposals" ADD CONSTRAINT "coop_supply_proposals_event_chk" CHECK (("coop_supply_proposals"."kind" = 'regular' and "coop_supply_proposals"."event_starts_on" is null and "coop_supply_proposals"."event_ends_on" is null) or ("coop_supply_proposals"."kind" = 'event' and "coop_supply_proposals"."event_starts_on" is not null and "coop_supply_proposals"."event_ends_on" >= "coop_supply_proposals"."event_starts_on"));--> statement-breakpoint
ALTER TABLE "cooperative_profiles" ADD CONSTRAINT "cooperative_profiles_collab_type_chk" CHECK ("cooperative_profiles"."collab_type" in ('cooperative','merchant_association','semi_franchise','other'));