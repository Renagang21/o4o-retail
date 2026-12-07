CREATE TYPE "public"."pc_device_status" AS ENUM('active', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."pc_job_status" AS ENUM('waiting_for_user', 'queued', 'running', 'completed', 'failed', 'cancelled', 'needs_review');--> statement-breakpoint
CREATE TABLE "pc_designations" (
	"org_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"device_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"platform" text NOT NULL,
	"agent_version" text NOT NULL,
	"credential_hash" text NOT NULL,
	"status" "pc_device_status" DEFAULT 'active' NOT NULL,
	"capabilities" jsonb,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"channel" text NOT NULL,
	"request_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"kind" text NOT NULL,
	"input" jsonb NOT NULL,
	"risk" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"procedure_id" uuid,
	"status" "pc_job_status" NOT NULL,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"result" jsonb,
	"error" jsonb,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pc_jobs_risk_ck" CHECK ("pc_jobs"."risk" in ('read', 'confirm'))
);
--> statement-breakpoint
CREATE TABLE "pc_pairing_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"device_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pc_pairing_codes_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "pc_procedures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"input" jsonb NOT NULL,
	"follow_up" text DEFAULT '' NOT NULL,
	"use_count" integer DEFAULT 0 NOT NULL,
	"last_used_at" timestamp with time zone,
	"source_job_id" uuid,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "pc_designations" ADD CONSTRAINT "pc_designations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_designations" ADD CONSTRAINT "pc_designations_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_designations" ADD CONSTRAINT "pc_designations_device_id_pc_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pc_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD CONSTRAINT "pc_devices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD CONSTRAINT "pc_devices_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD CONSTRAINT "pc_devices_revoked_by_auth_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_device_id_pc_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pc_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_requested_by_auth_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_procedure_id_pc_procedures_id_fk" FOREIGN KEY ("procedure_id") REFERENCES "public"."pc_procedures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_confirmed_by_auth_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_reviewed_by_auth_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_pairing_codes" ADD CONSTRAINT "pc_pairing_codes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_pairing_codes" ADD CONSTRAINT "pc_pairing_codes_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_pairing_codes" ADD CONSTRAINT "pc_pairing_codes_device_id_pc_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pc_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedures" ADD CONSTRAINT "pc_procedures_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedures" ADD CONSTRAINT "pc_procedures_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pc_designations_uq" ON "pc_designations" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE INDEX "pc_devices_org_idx" ON "pc_devices" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pc_jobs_request_uq" ON "pc_jobs" USING btree ("org_id","requested_by","request_id");--> statement-breakpoint
CREATE INDEX "pc_jobs_device_status_idx" ON "pc_jobs" USING btree ("device_id","status");--> statement-breakpoint
CREATE INDEX "pc_jobs_org_created_idx" ON "pc_jobs" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pc_procedures_name_uq" ON "pc_procedures" USING btree ("org_id","name") WHERE "pc_procedures"."archived_at" is null;