import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/*
 * 처음 시작하기 안내와 PC 업무 프로그램 매뉴얼.
 * 안내 항목의 완료 여부는 저장하지 않는다(실제 자료로 매번 판단한다). 여기에는 회원이 직접 고른 것만 둔다.
 */

/**
 * 회원이 안내 항목에 남긴 표시: 나중에(later)·해당 없음(na)·안내 접기(hidden, 항목 키 '*').
 * scope 는 'me'(개인 안내) 또는 사업체 id. 소속이 끊긴 사업체의 행은 읽을 때 쓰지 않는다(권한이 아니다).
 */
export const onboardingMarks = pgTable(
  'onboarding_marks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    itemKey: text('item_key').notNull(),
    mark: text('mark').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.scope, t.itemKey] }), check('onboarding_marks_mark_ck', sql`${t.mark} in ('later','na','hidden')`)],
);

/**
 * 사업체 PC 에서 쓰는 업무 프로그램(POS·회계·재고 등)의 매뉴얼. 글로만 저장한다(파일 첨부는 후속).
 * 계정·비밀번호·인증서·고객/환자 정보는 넣지 않는다(서버가 흔한 형태를 거절한다).
 * 지우면 archivedAt 만 둔다(감사 기록과 함께 남김). 사업체를 지우면 함께 지워진다.
 */
export const programManuals = pgTable(
  'program_manuals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    programName: text('program_name').notNull(),
    programVersion: text('program_version').notNull().default(''),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** 원본 위치 메모(예: 제조사 누리집 주소, PC 의 폴더 이름). 파일 자체는 받지 않는다 */
    sourceNote: text('source_note').notNull().default(''),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [index('program_manuals_org_idx').on(t.orgId, t.updatedAt)],
);
