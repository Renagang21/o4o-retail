-- 매장 PC: AI 는 프로그램을 실행하지 않는다(2026-12-14). 사용자가 이미 실행한 프로그램을 찾아 쓴다.
-- 1) 저장된 절차·진행 중 실행의 '프로그램 실행' 단계를 '실행 중인 프로그램 확인'(같은 이름)으로 바꾼다.
--    프로그램이 실행 중이 아니면 그 단계에서 실행 중인 프로그램 목록과 함께 멈춘다.
UPDATE "pc_procedures" SET "steps" = (
  SELECT jsonb_agg(CASE WHEN s->>'kind' = 'program.run'
    THEN jsonb_build_object('kind', 'window.check', 'input', jsonb_build_object('program', s->'input'->'program', 'waitSeconds', 0), 'note', coalesce(s->>'note', ''))
    ELSE s END ORDER BY i)
  FROM jsonb_array_elements("steps") WITH ORDINALITY AS t(s, i))
WHERE "steps" @> '[{"kind":"program.run"}]';
--> statement-breakpoint
UPDATE "pc_procedure_runs" SET "steps" = (
  SELECT jsonb_agg(CASE WHEN s->>'kind' = 'program.run'
    THEN jsonb_build_object('kind', 'window.check', 'input', jsonb_build_object('program', s->'input'->'program', 'waitSeconds', 0), 'note', coalesce(s->>'note', ''))
    ELSE s END ORDER BY i)
  FROM jsonb_array_elements("steps") WITH ORDINALITY AS t(s, i))
WHERE "status" IN ('waiting_for_user', 'running') AND "steps" @> '[{"kind":"program.run"}]';
--> statement-breakpoint
-- 2) 지금 프로그램 실행 단계를 기다리는 절차 실행은 그 자리에서 취소한다(다시 실행하면 바뀐 단계로 돈다)
UPDATE "pc_procedure_runs" SET "status" = 'cancelled', "finished_at" = now()
WHERE "status" IN ('waiting_for_user', 'running')
  AND "id" IN (SELECT "run_id" FROM "pc_jobs" WHERE "kind" = 'program.run' AND "status" IN ('waiting_for_user', 'queued') AND "run_id" IS NOT NULL);
--> statement-breakpoint
-- 3) 아직 PC 에 내려가지 않은 프로그램 실행 요청은 취소한다(새 연결 프로그램은 실행하지 않는다)
UPDATE "pc_jobs" SET "status" = 'cancelled', "finished_at" = now(),
  "error" = '{"code":"PC_TASK_REMOVED","message":"프로그램 실행 업무는 없어졌습니다. 사용자가 PC 에서 프로그램을 직접 실행한 뒤 요청하세요."}'::jsonb
WHERE "kind" = 'program.run' AND "status" IN ('waiting_for_user', 'queued');
--> statement-breakpoint
-- 4) PC 가 알려 둔 프로그램 별칭 목록은 더 쓰지 않는다
UPDATE "pc_devices" SET "capabilities" = "capabilities" - 'programs' WHERE "capabilities" ? 'programs';
