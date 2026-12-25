import type { AiChannel, SiteInfo } from '@o4o-retail/shared';
import type { ZodRawShape, z } from 'zod';
import type { MCP_SCOPES } from '../auth.js';
import type { Db } from '../db/client.js';
import type { Actor, OrgScope } from '../http/context.js';
import type { Permission } from '../http/permissions.js';

/**
 * 외부 AI(MCP) 도구 정의 계약 (Core + Extension WO-B).
 * - 도구 파일(tools/*)은 이 모양으로 정의만 하고, 인증·동의 범위·사업체 권한·구독 확인·쓰기 감사·응답 크기 한도는
 *   등록 한 곳(mcp.ts buildServer)이 맡는다. 도구는 이미 확인된 사업체 범위(ctx.scope)만 받으므로 권한 확인을 빠뜨릴 수 없다.
 * - 도구 목록·이름·입력·응답(외부 계약)은 영역 파일이 늘어도 이 모양으로만 바뀐다.
 */
/** 카카오 기준: 도구 설명에 서비스 이름을 영·국문으로 함께 적는다(공통 묶음 모든 채널) */
export const SERVICE_NAME = 'O4O Retail(오포오 리테일)';
/**
 * retailtok 서비스(APP_SERVICE=retailtok, PlayMCP 등록)에서 외부 AI 에 보이는 서비스 이름을 retailtok 으로 바꾼다.
 * 서버 이름·안내(instructions)·도구 설명·제목과 몇몇 안내 글에만 쓴다. 도구 이름·입력 구조는 그대로이고,
 * o4o-retail 서비스(ChatGPT·일반 연결)의 글은 바뀌지 않는다(대표자 결정 2026-12-18).
 */
export const RETAILTOK_SERVICE_NAME = 'retailtok(리테일톡)';
export const brandFor = (service: 'o4o-retail' | 'retailtok') => (text: string) =>
  service !== 'retailtok'
    ? text
    : text
        .replaceAll(SERVICE_NAME, RETAILTOK_SERVICE_NAME)
        .replaceAll('O4O Retail', 'retailtok')
        .replaceAll('O4O 운영자', 'retailtok 운영자')
        .replaceAll('O4O 발주 화면', 'retailtok 발주 화면');

export type McpScope = (typeof MCP_SCOPES)[number];

export type ToolHints = { title?: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint?: boolean; openWorldHint: boolean };

export interface ToolCtx {
  db: Db;
  actor: Actor;
  /** 감사·기록에 남기는 경로(mcp:클라이언트) */
  channel: string;
  /** 연결 종류(chatgpt·general). 외부 AI 채널별 상품 제한·도구 묶음에 쓴다 */
  aiChannel: AiChannel;
  publicOrigin: string;
  /** 도구가 선언한 permission 으로 서버가 확인한 사업체 범위 */
  scope: OrgScope;
  /** 이 사업체의 웹 업무 화면 주소(item: 업무 메뉴 id). 화면에서 마무리할 일을 안내할 때 쓴다 */
  screenUrl: (item?: string) => string;
}

/**
 * 구조화 결과(structuredContent)의 모양 설명. outputSchema 로 알린다.
 * - list: 결과가 목록이면 { items, count } 로 감싸 보낸다(글 응답은 예전 그대로 목록).
 * - fields: 결과 객체의 최상위 칸과 그 뜻. 다른 칸이 더 있어도 된다(열린 객체).
 */
export type ToolOutput = { list: string } | { fields: Record<string, string> };

export interface McpTool<S extends ZodRawShape = ZodRawShape> {
  name: string;
  /** OAuth 동의 범위 */
  consent: McpScope;
  /** 사업체 권한(사업체 종류·역할). workspace 의 '쓸 수 있는 도구'도 이 값으로 만든다 */
  permission: Permission;
  description: string;
  /** orgId 를 뺀 입력. orgId 는 등록할 때 붙인다 */
  input: S;
  hints: ToolHints;
  /** 결과 모양(구조화 결과·outputSchema). 모든 도구가 적는다(시험이 확인) */
  output: ToolOutput;
  /**
   * 'requestId': 새로 만드는 도구. 입력에 선택 requestId(UUID)를 붙이고, 같은 requestId·같은 입력의 재전송은
   * 처음 결과를 돌려준다(24시간 안 AI 재시도로 두 번 만들어지지 않게). 다른 입력이면 REQUEST_ID_REUSED.
   */
  replay?: 'requestId';
  /** 목록 결과의 최대 행 수(업무 함수의 상한). 결과가 이만큼이면 구조화 결과에 hasMore: true 와 좁히는 방법을 알린다 */
  pageLimit?: number | ((input: Record<string, unknown>) => number);
  /** 다음 쪽을 받는 방법(도구마다 다르다). 없으면 '조건을 좁히세요'만 안내한다 */
  pageNext?: string;
  /** 'screen': 요청만 만들고 사람이 화면에서 확인해야 실행된다(문서의 '위험' 표시). 설명 글이 아니라 이 칸으로 정한다 */
  confirm?: 'screen';
  /**
   * 이 연결 종류에는 도구를 등록하지 않는다(tools/list 에도 없고 호출도 안 됨). 예: ChatGPT 첫 제출에서 범용 PC 실행 도구.
   * 서비스 기능을 줄이는 것이 아니라 그 외부 AI 채널의 도구 묶음에서 빼는 것이다(Claude 등 다른 연결은 그대로).
   */
  excludeFrom?: readonly AiChannel[];
  /**
   * 공통 묶음에서만: orgId 대신 개인 대상(예: 포럼)으로도 쓴다. orgId 를 비우고 이 입력을 주면 사업체 없이 본인 것으로 처리한다.
   * 새 도구를 만들지 않고 같은 업무(글 초안)의 대상을 넓히는 용도. legacy 묶음은 orgId 필수 그대로.
   */
  personal?: {
    input: ZodRawShape;
    /** 이 입력 칸이 있으면 개인 대상 처리 */
    key: string;
    handle: (ctx: PersonalCtx, input: Record<string, unknown>) => Promise<unknown>;
  };
  handle: (ctx: ToolCtx, input: z.infer<z.ZodObject<S>>) => Promise<unknown>;
  /**
   * 공용 체험 가상 처리기(외부 AI PC 3개, o4o-management #45 B안). 보호 ON·Demo 매장·Demo 계정이 모두 맞을 때만 handle 대신 부른다.
   * 이름·입력·동의·권한 검사는 같고, 실제 업무 함수(기기·작업 큐)를 부르지 않는다. 없으면 그 도구는 지금처럼 막힌다.
   */
  demoVirtual?: (ctx: ToolCtx, input: z.infer<z.ZodObject<S>>) => Promise<unknown>;
}

/** 사업체 없이 로그인 회원 본인 것으로 처리할 때의 실행 정보 */
export interface PersonalCtx {
  db: Db;
  actor: Actor;
  site: SiteInfo;
}

/** 입력 타입 추론을 살리려고 도구마다 이 함수로 감싼다 */
export const tool = <S extends ZodRawShape>(t: McpTool<S>): McpTool => t as unknown as McpTool;

export const READ: ToolHints = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
/** 새로 만들기(덮어쓰지 않음) */
export const CREATE = (idempotent: boolean): ToolHints => ({ readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false });
/** 기존 값을 고치거나 덮어씀 → ChatGPT 가 실행 전에 사용자 확인 */
export const OVERWRITE = (idempotent: boolean, openWorld = false): ToolHints => ({ readOnlyHint: false, destructiveHint: true, idempotentHint: idempotent, openWorldHint: openWorld });

/** 사업체 없이 쓰는 도구의 실행 정보(공개 조회·소비자 문의). actor 는 로그인 안 한 공개 호출이면 null */
export interface AccountCtx {
  db: Db;
  actor: Actor | null;
  aiChannel: AiChannel;
  publicOrigin: string;
}

/**
 * 사업체 없이 쓰는 도구(공통 묶음). orgId 를 받지 않고, 사업체 권한 대신
 * - consent: null 이면 로그인 없이 누구나(공개 정보만), 아니면 로그인 회원 본인 자료만(동의 범위 확인).
 */
export interface AccountTool<S extends ZodRawShape = ZodRawShape> {
  name: string;
  consent: McpScope | null;
  description: string;
  input: S;
  hints: ToolHints & { title: string };
  output: ToolOutput;
  handle: (ctx: AccountCtx, input: z.infer<z.ZodObject<S>>) => Promise<unknown>;
}
export const accountTool = <S extends ZodRawShape>(t: AccountTool<S>): AccountTool => t as unknown as AccountTool;
