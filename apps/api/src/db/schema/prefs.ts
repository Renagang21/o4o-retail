import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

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
