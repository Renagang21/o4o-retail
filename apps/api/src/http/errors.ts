import type { ApiError } from '@o4o-retail/shared';
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly nextAction?: string,
    /** 화면·외부 AI 가 다음 조치를 고르는 데 필요한 구조화된 정보 (예: 확정을 막는 항목) */
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const unauthorized = () =>
  new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.', '로그인한 뒤 다시 시도하세요.');
export const forbidden = (message = '이 작업을 할 권한이 없습니다.', nextAction?: string) =>
  new AppError(403, 'FORBIDDEN', message, nextAction);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what}을(를) 찾을 수 없습니다.`);
export const conflict = (code: string, message: string, nextAction?: string) =>
  new AppError(409, code, message, nextAction);
export const badRequest = (code: string, message: string, nextAction?: string) =>
  new AppError(400, code, message, nextAction);

function body(code: string, message: string, nextAction?: string, details?: unknown): ApiError {
  return { error: { code, message, ...(nextAction ? { nextAction } : {}), ...(details !== undefined ? { details } : {}) } };
}

/** 유일 제약별 안내. 동시 요청이 앞선 검사를 함께 통과해 DB 제약에 걸린 경우다. */
const uniqueMessages: Record<string, [code: string, message: string, nextAction?: string]> = {
  products_verified_barcode_uq: ['PRODUCT_EXISTS', '같은 바코드의 검수 상품이 이미 있습니다.', '중복 등록이면 반려하세요.'],
  store_sites_slug_uq: ['SITE_SLUG_TAKEN', '이미 다른 매장이 쓰는 홈페이지 주소입니다.', '다른 주소를 정하세요.'],
  recruitments_supplier_product_uq: ['RECRUITMENT_EXISTS', '이 상품의 모집이 이미 있습니다.', '기존 모집을 고치거나 다시 여세요.'],
  recruitment_applications_active_uq: ['ALREADY_APPLIED', '이미 신청했거나 승인된 모집입니다.'],
  funding_participants_active_uq: ['ALREADY_JOINED', '이미 참여 의사를 등록한 상품 런칭입니다.'],
  funding_accounts_pending_uq: ['ACCOUNT_REVIEW_PENDING', '검토 중인 계좌 변경이 이미 있습니다.', '운영자 검토가 끝난 뒤 다시 요청하세요.'],
  campaign_participations_uq: ['ALREADY_APPLIED', '이미 지원한 캠페인입니다.'],
  policy_documents_open_uq: ['POLICY_SCOPE_BUSY', '같은 약관을 동시에 게시하고 있습니다.', '화면을 새로 불러온 뒤 다시 시도하세요.'],
  community_forums_slug_uq: ['FORUM_SLUG_TAKEN', '이미 쓰는 포럼 주소입니다.', '다른 주소를 정하세요.'],
  cooperative_profiles_slug_uq: ['COOP_SLUG_TAKEN', '이미 다른 조합이 쓰는 공개 주소입니다.', '다른 주소를 정하세요.'],
  coop_supply_proposals_pending_uq: ['PROPOSAL_PENDING', '이 조합에 검토 대기 중인 제안이 이미 있습니다.', '앞 제안을 철회한 뒤 다시 보내거나, 조합의 결정을 기다리세요.'],
  coop_supply_proposals_approved_uq: ['PROPOSAL_BUSY', '같은 공급자의 조건을 동시에 승인하고 있습니다.', '목록을 새로 불러온 뒤 다시 시도하세요.'],
  policy_documents_scope_version_uq: ['POLICY_VERSION_TAKEN', '같은 판 번호가 이미 있습니다.', '다시 시도하세요.'],
};

/** DB 유일 제약 위반(23505)을 409 로 바꾼다. 화면 API와 외부 AI 도구가 함께 쓴다. */
export function fromDbError(err: unknown): AppError | null {
  const e = (err as { code?: string; cause?: unknown })?.code === '23505' ? err : (err as { cause?: unknown })?.cause;
  const pg = e as { code?: string; constraint?: string } | undefined;
  if (pg?.code !== '23505') return null;
  const [code, message, nextAction] = uniqueMessages[pg.constraint ?? ''] ?? ['CONFLICT', '이미 같은 자료가 있습니다.'];
  return new AppError(409, code, message, nextAction);
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((caught: FastifyError | Error, request, reply) => {
    const err = fromDbError(caught) ?? caught;
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(body(err.code, err.message, err.nextAction, err.details));
    }
    if (err instanceof ZodError) {
      const fields = err.issues.map((i) => `${i.path.join('.') || '(본문)'}: ${i.message}`).join('; ');
      return reply.status(400).send(body('INVALID_INPUT', `입력값을 확인하세요. ${fields}`));
    }
    const status = (err as FastifyError).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send(body('BAD_REQUEST', err.message));
    }
    request.log.error({ err }, 'unhandled error');
    return reply.status(500).send(body('INTERNAL', '처리 중 오류가 발생했습니다.', '잠시 후 다시 시도하세요.'));
  });
}
