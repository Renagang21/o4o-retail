import { bizTools, runBizTool } from '../../ai/tools.js';
import { READ, tool } from '../define.js';

/** 내장 AI 와 같은 정의를 쓰는 조회 도구(운영 요약·매입 분석·공급 상품·업무 안내·협업체 등) */
export const sharedBizTools = bizTools
  .filter((t) => t.mcp && !t.write)
  .map((t) =>
    tool({
      name: t.name,
      consent: t.mcpScope,
      permission: t.permission,
      description: t.description,
      input: t.input.shape,
      hints: READ,
      pageLimit: t.pageLimit,
      pageNext: t.pageNext,
      // PC 도구는 ChatGPT 첫 제출 묶음에서 뺀다(pc.ts 와 같은 기준)
      ...(t.mcpScope === 'pc:use' ? { excludeFrom: ['chatgpt'] as const } : {}),
      output: t.output ?? missingOutput(t.name),
      handle: ({ db, scope, channel }, input) => runBizTool(db, scope, t.name, input, channel),
    }),
  );

function missingOutput(name: string): never {
  throw new Error(`외부 AI 도구 ${name} 에 결과 모양(output)이 없습니다`);
}
