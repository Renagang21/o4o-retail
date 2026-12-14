/*
 * 업무 지식: 업무별 사용 안내와 오류 복구 안내 (약국 O4O work-guide · 오류 다음 조치 방식 계승).
 * 글의 원본은 src/ai/guides/*.md 다. 이 파일은 생성 결과(knowledge.generated.ts)를 쓰기 좋게 묶기만 한다.
 * - 내장 AI 는 업무 안내를 시스템 안내로 받는다.
 * - 외부 AI 는 get_work_guide 로 업무 전체 안내를, 업무 도구의 결과·오류에서 그 업무에 필요한 칸만 받는다.
 * 권한·확인·중복 방지·성공 판정은 프로그램이 한다. 여기 글로 프로그램 동작을 대신하지 않는다.
 */
import { errorRecovery, guideErrors, guideTools, workGuides } from './knowledge.generated.js';

export { errorRecovery, internalAiRules, internalGuides, mcpInstructions, statusNext, workGuides } from './knowledge.generated.js';

export type WorkGuideTopic = keyof typeof workGuides;
export const workGuideTopics = Object.keys(workGuides) as WorkGuideTopic[];

/** 도구 결과에 붙이는 칸: 실행 전에 확인할 것·상태 정보 쓰는 법·결과 설명·다음 업무. 순서·주의 같은 전체 안내는 get_work_guide 로 */
const RESULT_KEYS = ['confirm', 'state', 'results', 'next'] as const;

/**
 * 도구 → 업무 안내 찾기. 한 도구가 여러 업무에 있으면 업무 순서가 앞선 것부터 본다.
 * - resultGuideFor: 결과에 붙일 칸(원본에 해당 칸이 없으면 undefined — 결과를 바꾸지 않는다)
 * - errorGuideFor: 그 오류 코드에 대한 그 업무의 안내만(다른 업무 안내는 섞지 않는다)
 */
export function guideLookup(guides: Record<string, Record<string, unknown>>, tools: Record<string, readonly string[]>, errors: Record<string, Record<string, string>>) {
  const topicsByTool = new Map<string, string[]>();
  for (const [topic, list] of Object.entries(tools)) for (const t of list) topicsByTool.set(t, [...(topicsByTool.get(t) ?? []), topic]);
  const topicsOf = (tool: string) => topicsByTool.get(tool) ?? [];
  return {
    resultGuideFor(tool: string): Record<string, unknown> | undefined {
      for (const topic of topicsOf(tool)) {
        const g = guides[topic];
        if (!g) continue;
        const picked = Object.fromEntries(RESULT_KEYS.filter((k) => g[k]).map((k) => [k, g[k]]));
        if (Object.keys(picked).length) return { topic, ...picked };
      }
      return undefined;
    },
    errorGuideFor(tool: string, code: string): string | undefined {
      for (const topic of topicsOf(tool)) if (errors[topic]?.[code]) return errors[topic][code];
      return undefined;
    },
  };
}

export const { resultGuideFor, errorGuideFor } = guideLookup(workGuides as unknown as Record<string, Record<string, unknown>>, guideTools, guideErrors);

/** 오류 코드 → 사용자가 할 다음 조치 (서버 오류의 nextAction 이 없을 때 쓴다) */
export const recoveryFor = (code: string, nextAction?: string) => nextAction ?? errorRecovery[code] ?? errorRecovery.INTERNAL!;
