import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { orgKinds } from '@o4o-retail/shared';
import * as schema from '../src/db/schema/index.js';
import { dataExports, exportsFor } from '../src/exports/registry.js';

/**
 * 자료 묶음 누락 방지(STAGE 5 S5-E). 사업체 칸(org_id·store_org_id·supplier_org_id·cooperative_org_id 등)이 있는 표는
 * 자료 묶음 내보내기(registry.ts)에 들어 있거나, 아래에 묶음에 넣지 않는 이유가 적혀 있어야 한다.
 * 새 표를 만들면 이 시험이 실패한다: 내보내기를 등록하거나 이유를 적는다.
 */
const NOT_EXPORTED: Record<string, string> = {
  // 내부 기록·운영 장치(사업체가 만든 업무 자료가 아님)
  admin_task_marks: '운영자 처리 업무 표시(확인 중·보류·보완 요청, 일시)',
  ai_action_logs: '내장 AI 실행 기록(감사용)',
  ai_pending_actions: '내장 AI 확인 대기(일시)',
  ai_usage_logs: 'AI 사용량·비용 기록(운영)',
  audit_logs: '감사 기록(운영자 보관, 화면 활동 기록으로 열람)',
  import_requests: '재전송 처리용 결과 기억',
  mail_outbox: '메일 발송 대기열',
  notifications: '알림(일시)',
  notification_seen: '알림 읽음 표시',
  user_notices: '개인 공지 읽음',
  public_views_daily: '공개 화면 조회 수 집계',
  sheet_layouts: '엑셀 칸 맞춤 기억(설정)',
  store_data_settings: '판매 수집 설정',
  store_data_imports: '판매 자료 가져오기 이력(자료 자체는 판매기록·재고기록)',
  // 연결 장치·인증
  invitations: '초대 링크(일시)',
  memberships: '구성원(사업체 정보 화면에서 확인)',
  pc_devices: 'PC 연결 장치',
  pc_pairing_codes: 'PC 연결 코드(일시)',
  pc_designations: 'PC 지정 정보',
  pc_jobs: 'PC 작업 실행 기록',
  pc_procedures: 'PC 절차 정의(설정)',
  pc_procedure_runs: 'PC 절차 실행 기록',
  // 동의·약관·결제 계약(법정 보관, 계약 자료 화면에서 확인)
  policy_acceptances: '약관 동의 증빙(운영자 보관, 계약 자료 화면)',
  subscription_price_consents: '가격 변경 동의 증빙(운영자 보관)',
  subscriptions: '구독 상태(계약 자료 화면)',
  payment_refunds: '환불(결제내역 CSV 의 환불 누계로 담음)',
  subsidy_records: '지원사업 기간(운영자 등록)',
  // 다른 화면·공개 자료로 확인
  content_assets: '이미지 원본은 묶음에 파일로 담음(콘텐츠이미지/)',
  trade_document_photos: '사진 원본은 묶음에 파일로 담음(거래장사진/)',
  store_sites: '매장 홈페이지(공개 화면)',
  screens: 'TV 화면 구성(설정)',
  qr_codes: 'QR 연결(설정)',
  consult_requests: '태블릿 직원 호출(일시)',
  store_messages: '고객 문의(소비자 개인 대화, 마지막 글 뒤 180일 정리)',
  product_guides: '상품 안내 문구(공개 화면)',
  inquiries: '문의함(운영자와 주고받은 기록)',
  products: '공통 상품(사업체 소유 아님)',
  product_info_submissions: '공통 상품 정보 제출(운영자 검토)',
  product_corrections: '공통 상품 정정 요청(운영자 검토)',
  community_forums: '커뮤니티 게시판(회원 공용)',
  cooperative_profiles: '협업체 안내(공개 화면)',
  cooperative_profile_versions: '협업체 안내 고친 이력',
  funding_notice_acks: '상품 런칭 안내 확인 표시',
};

const orgTables = () =>
  (Object.values(schema) as unknown[])
    .filter((v): v is PgTable => v instanceof PgTable)
    .map((t) => getTableConfig(t))
    .filter((c) => c.columns.some((col) => /(^|_)org_id$/.test(col.name) && col.name !== 'source_org_id'))
    .map((c) => c.name)
    .sort();

describe('자료 내보내기 등록부', () => {
  it('사업체 자료 표는 묶음에 들어 있거나 넣지 않는 이유가 적혀 있다', () => {
    const exported = new Set(dataExports.flatMap((e) => e.tables));
    const missing = orgTables().filter((t) => !exported.has(t) && !NOT_EXPORTED[t]);
    expect(missing).toEqual([]);
    // 이유 목록에 남은 표 이름이 실제로 있어야 한다(표를 지우면 목록도 정리)
    expect(Object.keys(NOT_EXPORTED).filter((t) => !orgTables().includes(t))).toEqual([]);
    // 둘 다에 있으면 안 된다
    expect(Object.keys(NOT_EXPORTED).filter((t) => exported.has(t))).toEqual([]);
  });

  it('키·파일 이름이 겹치지 않고, 모든 사업체 종류가 묶음을 가진다', () => {
    expect(new Set(dataExports.map((e) => e.key)).size).toBe(dataExports.length);
    for (const k of orgKinds) {
      const files = exportsFor(k).map((e) => e.file);
      expect(files.length).toBeGreaterThan(0);
      expect(new Set(files).size).toBe(files.length);
    }
  });
});
