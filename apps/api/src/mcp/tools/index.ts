import type { McpTool } from '../define.js';
import { sharedBizTools } from './biz.js';
import { catalogTools } from './catalog.js';
import { contentTools } from './content.js';
import { cooperationTools } from './cooperation.js';
import { ledgerTools } from './ledger.js';
import { messageTools } from './messages.js';
import { pcTools } from './pc.js';
import { productDataTools } from './product-data.js';
import { supportTools } from './support.js';
import { workdayTools } from './workday.js';

/**
 * 외부 AI 도구 목록(구성 루트). 영역 파일을 더할 때는 여기에만 이어 붙인다.
 * 이름이 겹치면 서버를 만들 때 바로 실패한다(시험이 확인).
 */
export const mcpTools: McpTool[] = [
  ...catalogTools,
  ...productDataTools,
  ...ledgerTools,
  ...contentTools,
  ...cooperationTools,
  ...sharedBizTools,
  ...pcTools,
  ...supportTools,
  ...workdayTools,
  ...messageTools,
];
