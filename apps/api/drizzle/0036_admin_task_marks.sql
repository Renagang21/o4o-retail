CREATE TABLE "admin_task_marks" (
	"kind" text NOT NULL,
	"target_id" text NOT NULL,
	"state" text NOT NULL,
	"assignee_user_id" text,
	"reason" text,
	"org_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_task_marks_kind_target_id_pk" PRIMARY KEY("kind","target_id"),
	CONSTRAINT "admin_task_marks_state_ck" CHECK ("admin_task_marks"."state" in ('in_review','on_hold','needs_changes'))
);
--> statement-breakpoint
ALTER TABLE "admin_task_marks" ADD CONSTRAINT "admin_task_marks_assignee_user_id_auth_user_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_task_marks" ADD CONSTRAINT "admin_task_marks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_task_marks_org_idx" ON "admin_task_marks" USING btree ("org_id","state");--> statement-breakpoint
CREATE INDEX "audit_logs_target_idx" ON "audit_logs" USING btree ("target_type","target_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");