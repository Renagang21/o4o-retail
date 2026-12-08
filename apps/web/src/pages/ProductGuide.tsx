import { PRODUCT_GUIDE_MAX, guideLangLabel, guideLangs, type GuideLang } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, ErrorNote, useAction, useLoad } from '../ui';

interface Guide {
  productId: string;
  videoUrl: string | null;
  guides: { lang: GuideLang; body: string; updatedAt: string }[];
}

/**
 * 취급상품의 언어별 안내와 영상 링크. QR 상품 페이지에서 손님이 언어를 골라 봅니다.
 * 번역은 매장이 직접 쓰거나 연결한 외부 AI(save_product_guide)로 넣습니다.
 */
export function ProductGuideEditor({ m, productId }: { m: MembershipView; productId: string }) {
  const canManage = m.role !== 'staff';
  const data = useLoad(() => api<Guide>(`/api/org/listings/${productId}/guide`, { org: m.orgId }), [m.orgId, productId]);
  const [lang, setLang] = useState<GuideLang>('ko');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [video, setVideo] = useState<string | null>(null);
  const action = useAction();
  const have = new Map(data.data?.guides.map((g) => [g.lang, g.body]));
  const text = draft[lang] ?? have.get(lang) ?? '';
  const videoText = video ?? data.data?.videoUrl ?? '';

  const saveGuide = () =>
    action.run(async () => {
      await api(`/api/org/listings/${productId}/guide`, { method: 'POST', org: m.orgId, body: { lang, body: text } });
      const { [lang]: _saved, ...rest } = draft;
      setDraft(rest);
      await data.reload();
    });
  const saveVideo = () =>
    action.run(async () => {
      await api(`/api/org/listings/${productId}/video`, { method: 'POST', org: m.orgId, body: { videoUrl: videoText.trim() || null } });
      setVideo(null);
      await data.reload();
    });

  return (
    <div className="stack-sm">
      <div className="tabs tabs-sm" role="tablist" aria-label="안내 언어">
        {guideLangs.map((l) => (
          <button key={l} role="tab" aria-selected={lang === l} className={lang === l ? 'is-active' : ''} onClick={() => setLang(l)}>
            {guideLangLabel[l]} {have.has(l) && <Badge tone="ok">있음</Badge>}
          </button>
        ))}
      </div>
      <textarea
        rows={5}
        value={text}
        maxLength={PRODUCT_GUIDE_MAX}
        disabled={!canManage}
        placeholder={lang === 'ko' ? '사용 방법·주의사항 등 손님에게 보일 안내 (일반 글)' : `${guideLangLabel[lang]} 안내. 연결한 외부 AI 에게 번역을 맡길 수도 있습니다.`}
        onChange={(e) => setDraft({ ...draft, [lang]: e.target.value })}
        aria-label={`${guideLangLabel[lang]} 안내`}
      />
      {canManage && (
        <div className="form-inline">
          <span className="muted small">비우고 저장하면 이 언어 안내를 지웁니다.</span>
          <button className="btn btn-sm btn-primary" disabled={action.busy || draft[lang] === undefined} onClick={saveGuide}>
            안내 저장
          </button>
        </div>
      )}
      <div className="form-inline">
        <input
          type="url"
          placeholder="상품 영상 링크 (유튜브·비메오·네이버TV 등 https)"
          value={videoText}
          disabled={!canManage}
          onChange={(e) => setVideo(e.target.value)}
          maxLength={500}
          aria-label="상품 영상 링크"
        />
        {canManage && (
          <button className="btn btn-sm" disabled={action.busy || video === null} onClick={saveVideo}>
            영상 링크 저장
          </button>
        )}
      </div>
      <ErrorNote error={action.error ?? data.error} loads={[data]} />
    </div>
  );
}
