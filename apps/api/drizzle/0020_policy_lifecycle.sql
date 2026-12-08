CREATE TYPE "public"."policy_audience" AS ENUM('all', 'store', 'supplier', 'cooperative', 'creator');--> statement-breakpoint
CREATE TYPE "public"."policy_change_type" AS ENUM('initial', 'minor', 'major');--> statement-breakpoint
ALTER TYPE "public"."policy_kind" ADD VALUE 'participation';--> statement-breakpoint
ALTER TYPE "public"."policy_status" ADD VALUE 'withdrawn';--> statement-breakpoint
CREATE TABLE "policy_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"email_queued" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "policy_acceptances_uq";--> statement-breakpoint
DROP INDEX "policy_documents_version_uq";--> statement-breakpoint
DROP INDEX "policy_documents_published_uq";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "termination_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "termination_requested_by" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "termination_reason" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "contract_ends_on" date;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "data_purge_on" date;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "termination_reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "renewal_notice_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "audience" "policy_audience" DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "decision" text DEFAULT 'accepted' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "method" text DEFAULT 'signup' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "ip" text;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD COLUMN "user_agent" text;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "audience" "policy_audience" DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "effective_to" date;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "change_type" "policy_change_type" DEFAULT 'initial' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "comparison" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "published_by" text;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "policy_documents" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "policy_notices" ADD CONSTRAINT "policy_notices_document_id_policy_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."policy_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy_notices" ADD CONSTRAINT "policy_notices_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "policy_notices_uq" ON "policy_notices" USING btree ("document_id","user_id");--> statement-breakpoint
ALTER TABLE "policy_documents" ADD CONSTRAINT "policy_documents_published_by_auth_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."auth_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "policy_acceptances_doc_user_idx" ON "policy_acceptances" USING btree ("document_id","user_id","accepted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "policy_documents_scope_version_uq" ON "policy_documents" USING btree ("kind","audience","version");--> statement-breakpoint
CREATE UNIQUE INDEX "policy_documents_open_uq" ON "policy_documents" USING btree ("kind","audience") WHERE "policy_documents"."status" = 'published' and "policy_documents"."effective_to" is null;--> statement-breakpoint
ALTER TABLE "policy_acceptances" ADD CONSTRAINT "policy_acceptances_decision_ck" CHECK ("policy_acceptances"."decision" in ('accepted', 'rejected'));--> statement-breakpoint
ALTER TABLE "policy_documents" ADD CONSTRAINT "policy_documents_period_ck" CHECK ("policy_documents"."effective_to" is null or "policy_documents"."effective_to" >= "policy_documents"."effective_date");--> statement-breakpoint
-- 이전 방식에서 '보관(archived)'된 판: 게시 판으로 돌리고 다음 판 시행일 전날을 적용 종료일로 둔다.
UPDATE "policy_documents" d SET "status" = 'published', "effective_to" = GREATEST(d."effective_date", (
  SELECT MIN(n."effective_date") - 1 FROM "policy_documents" n
  WHERE n."kind" = d."kind" AND n."audience" = d."audience" AND n."version" > d."version" AND n."status" IN ('published', 'archived')
)) WHERE d."status" = 'archived';--> statement-breakpoint
-- 원문 보존: 게시한 판(초안이 아닌 판)은 본문·제목·시행일·범위·판 번호를 바꿀 수 없고 지울 수도 없다.
-- 바꿀 수 있는 것은 적용 종료일·게시 취소 표시뿐이다(다음 판 게시·게시 취소 때).
CREATE OR REPLACE FUNCTION policy_documents_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'published policy document cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' AND (
    NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash OR
    NEW.title IS DISTINCT FROM OLD.title OR NEW.effective_date IS DISTINCT FROM OLD.effective_date OR
    NEW.kind IS DISTINCT FROM OLD.kind OR NEW.audience IS DISTINCT FROM OLD.audience OR
    NEW.version IS DISTINCT FROM OLD.version OR NEW.change_type IS DISTINCT FROM OLD.change_type OR
    NEW.change_reason IS DISTINCT FROM OLD.change_reason OR NEW.comparison IS DISTINCT FROM OLD.comparison OR
    NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.status = 'draft'
  ) THEN
    RAISE EXCEPTION 'published policy document is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER policy_documents_guard BEFORE UPDATE OR DELETE ON "policy_documents"
  FOR EACH ROW EXECUTE FUNCTION policy_documents_guard();--> statement-breakpoint
-- 응답 기록은 쌓기만 한다.
CREATE OR REPLACE FUNCTION policy_acceptances_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'policy responses are append-only' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER policy_acceptances_append_only BEFORE UPDATE ON "policy_acceptances"
  FOR EACH ROW EXECUTE FUNCTION policy_acceptances_append_only();
