CREATE TABLE "ai_connection_usage" (
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"last_call_at" timestamp with time zone NOT NULL,
	"last_call_ok" boolean NOT NULL,
	"last_error_code" text,
	"last_error_kind" text,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	CONSTRAINT "ai_connection_usage_user_id_client_id_pk" PRIMARY KEY("user_id","client_id"),
	CONSTRAINT "ai_connection_usage_kind_ck" CHECK ("ai_connection_usage"."last_error_kind" is null or "ai_connection_usage"."last_error_kind" in ('request','access','limit','server')),
	CONSTRAINT "ai_connection_usage_code_ck" CHECK ("ai_connection_usage"."last_error_code" is null or "ai_connection_usage"."last_error_code" ~ '^[A-Z][A-Z0-9_]{1,47}$')
);
--> statement-breakpoint
ALTER TABLE "ai_connection_usage" ADD CONSTRAINT "ai_connection_usage_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_connection_usage" ADD CONSTRAINT "ai_connection_usage_client_id_oauth_client_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_client"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_connection_usage_failure_idx" ON "ai_connection_usage" USING btree ("last_failure_at");