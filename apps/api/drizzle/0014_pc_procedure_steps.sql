-- 기존 한 단계 절차를 단계 목록으로 옮긴다
UPDATE "pc_procedures" SET "steps" = jsonb_build_array(jsonb_build_object('kind', "kind", 'input', "input", 'note', '')) WHERE "steps" IS NULL;--> statement-breakpoint
ALTER TABLE "pc_procedures" ALTER COLUMN "steps" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "pc_procedures" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "pc_procedures" DROP COLUMN "input";