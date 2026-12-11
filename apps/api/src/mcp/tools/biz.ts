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
      handle: ({ db, scope, channel }, input) => runBizTool(db, scope, t.name, input, channel),
    }),
  );
