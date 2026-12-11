import { sheetLayoutPurposes } from '@o4o-retail/shared';
import { jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { organizations } from './business.js';

/**
 * 회원 개인 설정(서버 저장: 다른 PC·휴대폰에서도 같다). 행이 없으면 기본값.
 * - homePinned: My Home 즐겨찾는 업무 공간(공간 키 목록, 최대 12)
 * - homeRecent: 최근 이동한 업무 공간(새것부터, 최대 8)
 * 공간 키는 `org:<사업체 id>` 또는 `space:<공동 공간>`이다. 소속이 없어진 키는 화면이 숨긴다.
 */
export const userPreferences = pgTable('user_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  homePinned: jsonb('home_pinned').$type<string[]>().notNull().default([]),
  homeRecent: jsonb('home_recent').$type<string[]>().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 엑셀·CSV 양식 기억(사업체·용도별). 같은 머리글 구조의 파일을 다시 올리면 칸 맞춤을 불러온다.
 * - fingerprint: 정규화·정렬한 머리글 이름 목록의 sha256(`layoutKeyOf`)
 * - mapping: 업무 칸 키 → 머리글 이름. 파일 내용(행)은 저장하지 않는다
 * 사업체·용도마다 최근 20개만 남긴다.
 */
export const sheetLayouts = pgTable(
  'sheet_layouts',
  {
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    purpose: text('purpose', { enum: sheetLayoutPurposes }).notNull(),
    fingerprint: text('fingerprint').notNull(),
    mapping: jsonb('mapping').$type<Record<string, string>>().notNull(),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.purpose, t.fingerprint] })],
);
