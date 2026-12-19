import { bizTools, runBizTool } from '../../ai/tools.js';
import { READ, tool } from '../define.js';
import { minimizePcRun } from './pc-common.js';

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
      // PC 절차 결과는 외부 AI 에 필요한 만큼만(pc-common 과 같은 범위). 내장 AI 는 runBizTool 그대로
      handle: async ({ db, scope, channel }, input) => {
        const out = await runBizTool(db, scope, t.name, input, channel);
        return t.name === 'get_pc_run' ? minimizePcRun(out as Parameters<typeof minimizePcRun>[0]) : out;
      },
    }),
  );

function missingOutput(name: string): never {
  throw new Error(`외부 AI 도구 ${name} 에 결과 모양(output)이 없습니다`);
}
