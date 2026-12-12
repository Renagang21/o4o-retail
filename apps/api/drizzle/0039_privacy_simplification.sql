DROP TABLE "withdrawn_accounts" CASCADE;--> statement-breakpoint
ALTER TABLE "subscription_price_consents" DROP COLUMN "ip";--> statement-breakpoint
ALTER TABLE "subscription_price_consents" DROP COLUMN "user_agent";--> statement-breakpoint
ALTER TABLE "policy_acceptances" DROP COLUMN "ip";--> statement-breakpoint
ALTER TABLE "policy_acceptances" DROP COLUMN "user_agent";