CREATE TYPE "public"."pc_run_status" AS ENUM('waiting_for_user', 'running', 'completed', 'failed', 'cancelled', 'needs_review');--> statement-breakpoint
CREATE TABLE "pc_procedure_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"procedure_id" uuid,
	"name" text NOT NULL,
	"device_id" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"channel" text NOT NULL,
	"request_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"steps" jsonb NOT NULL,
	"risk" text NOT NULL,
	"status" "pc_run_status" NOT NULL,
	"current_step" integer DEFAULT 0 NOT NULL,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pc_runs_risk_ck" CHECK ("pc_procedure_runs"."risk" in ('read', 'confirm'))
);
--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD COLUMN "step_index" integer;--> statement-breakpoint
ALTER TABLE "pc_procedures" ADD COLUMN "steps" jsonb;--> statement-breakpoint
ALTER TABLE "pc_procedure_runs" ADD CONSTRAINT "pc_procedure_runs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedure_runs" ADD CONSTRAINT "pc_procedure_runs_procedure_id_pc_procedures_id_fk" FOREIGN KEY ("procedure_id") REFERENCES "public"."pc_procedures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedure_runs" ADD CONSTRAINT "pc_procedure_runs_device_id_pc_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pc_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedure_runs" ADD CONSTRAINT "pc_procedure_runs_requested_by_auth_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pc_procedure_runs" ADD CONSTRAINT "pc_procedure_runs_confirmed_by_auth_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pc_runs_request_uq" ON "pc_procedure_runs" USING btree ("org_id","requested_by","request_id");--> statement-breakpoint
CREATE INDEX "pc_runs_org_created_idx" ON "pc_procedure_runs" USING btree ("org_id","created_at");--> statement-breakpoint
ALTER TABLE "pc_jobs" ADD CONSTRAINT "pc_jobs_run_id_pc_procedure_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."pc_procedure_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pc_jobs_run_step_uq" ON "pc_jobs" USING btree ("run_id","step_index");