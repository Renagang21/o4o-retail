import { contentTemplates, contentTemplatesFor } from '@o4o-retail/shared';
import { describe, expect, it } from 'vitest';
import { sanitizeContentHtml } from '../src/content/sanitize.js';

/** 콘텐츠 템플릿: 정제를 그대로 통과하고, 사업체 종류마다 고를 틀이 있다 */
describe('콘텐츠 템플릿', () => {
  it('모든 틀의 본문은 정제에서 지워지는 것이 없다', () => {
    for (const t of contentTemplates) {
      const r = sanitizeContentHtml(t.body, new Set());
      expect(r.removed, t.id).toEqual([]);
      expect(t.title.length).toBeLessThanOrEqual(120);
      expect(t.summary.length).toBeLessThanOrEqual(300);
    }
  });
  it('id 는 겹치지 않고, 매장·공급자·협업체 모두 틀이 있다', () => {
    expect(new Set(contentTemplates.map((t) => t.id)).size).toBe(contentTemplates.length);
    for (const k of ['store', 'supplier', 'cooperative'] as const) expect(contentTemplatesFor(k).length).toBeGreaterThan(1);
    expect(contentTemplatesFor('supplier').some((t) => t.id === 'store-notice')).toBe(false);
  });
});
