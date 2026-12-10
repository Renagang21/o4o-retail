CREATE TYPE "public"."price_consent_decision" AS ENUM('accepted', 'rejected');--> statement-breakpoint
CREATE TABLE "subscription_price_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"charge_at" timestamp with time zone NOT NULL,
	"previous_won" integer,
	"amount_won" integer NOT NULL,
	"decision" "price_consent_decision" NOT NULL,
	"decided_by" text NOT NULL,
	"ip" text,
	"user_agent" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_user" ADD COLUMN "age_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "agreed_amount_won" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "price_consent_requested_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscription_price_consents" ADD CONSTRAINT "subscription_price_consents_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_price_consents" ADD CONSTRAINT "subscription_price_consents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_price_consents" ADD CONSTRAINT "subscription_price_consents_decided_by_auth_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscription_price_consents_sub_idx" ON "subscription_price_consents" USING btree ("subscription_id","charge_at");--> statement-breakpoint
-- 기존 구독: 마지막으로 실제 결제된(0원 초과) 금액을 동의 금액으로 둔다. 결제 기록이 없으면(지원사업만) 비워 두어 유료 전환 때 동의를 받는다.
UPDATE "subscriptions" s SET "agreed_amount_won" = p."amount_won"
FROM (
  SELECT DISTINCT ON ("subscription_id") "subscription_id", "amount_won"
  FROM "payments"
  WHERE "status"::text IN ('done', 'partial_canceled') AND "amount_won" > 0
  ORDER BY "subscription_id", "period_start" DESC
) p
WHERE p."subscription_id" = s."id";
