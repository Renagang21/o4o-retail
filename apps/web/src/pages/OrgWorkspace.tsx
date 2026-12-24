import { kindSpace, legacyWorkItemIds, type SpaceKey } from '@o4o-retail/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { revealSelectedTabs } from '../a11y';
import { api, kindLabel, roleLabel, type MembershipView } from '../api';
import { Dropdown } from '../shell/TopBar';
import { HOME, MANAGE, areaOf, menuFor, spaceItems, type Menu, type MenuItem } from '../shell/workspaceMenu';
import { HomeConnections } from '../parts/HomeConnections';
import { serviceKey, spaceHref } from '../site';
import { useTabBrand } from '../tabBrand';
import { Badge, confirmDialog, formatDate, noticeDialog } from '../ui';
import { HomeSignals } from './Activity';
import { OrgStartCard } from './GettingStarted';
import { ChatGptConnect } from '../parts/ChatGptConnect';
import { Notifications } from './Notifications';
import type { WorkTarget } from '../parts/workTarget';

type Space = SpaceKey | 'single' | 'apex' | 'admin';

/** 고른 업무를 주소에 남긴다(새로 고침·뒤로 가기·알림 링크). 옛 ?tab= 은 지운다 */
function writeUrl(area: string, item: string | null) {
  const q = new URLSearchParams(window.location.search);
  q.delete('tab');
  q.set('area', area);
  if (item) q.set('item', item);
  else q.delete('item');
  window.history.replaceState(null, '', `${window.location.pathname}?${q.toString()}${window.location.hash}`);
}

/** 목록 거르기 조건(useListQuery 가 남긴 ?이름.키=값)만 주소에서 지운다 */
function clearListQueries() {
  const q = new URLSearchParams(window.location.search);
  for (const k of [...q.keys()]) if (k.includes('.')) q.delete(k);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}${window.location.hash}`);
}

/** 처음 열 업무: ?item=·옛 ?tab=·카드 등록 뒤 ?billing → 그 항목, ?area= → 그 영역, 아니면 홈 */
function initial(menu: Menu): { area: string; item: string | null } {
  const q = new URLSearchParams(window.location.search);
  const asked0 = q.has('billing') ? 'billing' : (q.get('item') ?? q.get('tab'));
  const want = asked0 ? (legacyWorkItemIds[asked0] ?? asked0) : null;
  const area = want ? areaOf(menu, want) : null;
  if (want && area) return { area, item: want };
  const asked = q.get('area');
  const a = menu.areas.find((x) => x.id === asked);
  if (a) return { area: a.id, item: a.list[0]?.id ?? null };
  if (asked === MANAGE && menu.manage.list.length) return { area: MANAGE, item: menu.manage.list[0]!.id };
  return { area: HOME, item: null };
}

/**
 * 사업체 업무 화면: 사업체 머리(이름·다른 사업체 선택·알림) → 위쪽 업무 영역 → 영역의 세부 항목 → 기존 업무 화면.
 * 사업체 관리(정보·구성원·구독 등)는 오른쪽 보조 메뉴. 상품 런칭·캠페인 업무는 그 공간으로 이동한다(중복 화면 없음).
 */
export function OrgWorkspace({ m, space, picker }: { m: MembershipView; space: Space; picker?: ReactNode }) {
  if (space === 'funding' || space === 'campaign') return <SpaceWork m={m} items={spaceItems(m, space)} picker={picker} />;
  return <AreaWork m={m} space={space} picker={picker} />;
}

/** 다른 공간에서 하는 업무인지(한 주소 개발 방식에서는 모두 이 자리에서) */
const elsewhere = (i: MenuItem, space: Space) => !!i.space && space !== 'single' && space !== i.space;
const outHref = (i: MenuItem, m: MembershipView) => spaceHref(i.space!, `/?org=${encodeURIComponent(m.orgId)}`);

function OrgHead({ m, picker, children }: { m: MembershipView; picker?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <header className="page-head org-head">
        <h1>{m.name}</h1>
        <Badge>{kindLabel[m.kind]}</Badge>
        <Badge tone="ok">{roleLabel[m.role]}</Badge>
        {picker}
        <Notifications m={m} />
      </header>
      {children}
    </>
  );
}

function Limited({ m, onBilling }: { m: MembershipView; onBilling?: (() => void) | undefined }) {
  if (!m.serviceLimited) return null;
  return (
    <div className="notice-band warn" role="status">
      <strong>구독이 없거나 끝나 업무 이용이 제한되었습니다.</strong> 기존 자료 조회·내보내기, 재구독·결제수단 변경, 해지·양도는 할 수 있습니다.
      홈페이지·QR·TV·태블릿 공개 화면도 멈춰 있으며, 자료와 공개 주소는 그대로 보관됩니다.{' '}
      {onBilling && (
        <button className="link" onClick={onBilling}>
          구독·결제로 가기
        </button>
      )}
    </div>
  );
}

/** 체험 매장 안내: 무엇이 되고 안 되는지, 언제 지워지는지. 본인이 언제든 초기화할 수 있다 */
function TrialBand({ m }: { m: MembershipView }) {
  if (!m.trial) return null;
  const reset = async () => {
    if (!(await confirmDialog('체험 매장과 그 안의 상품·초안을 모두 지웁니다. 되돌릴 수 없습니다. 초기화할까요?', { confirmLabel: '초기화', danger: true }))) return;
    await api('/api/trial-store/reset', { method: 'POST' });
    window.location.assign('/my');
  };
  return (
    <div className="notice-band info" role="status">
      <strong>체험 매장입니다.</strong> 상품 취급·콘텐츠 초안을 저장해 두고 다시 로그인해 이어서 볼 수 있습니다.
      실제 결제·발주·발송·PC 연결·사진 올리기는 되지 않으며, 다른 사람은 이 매장을 볼 수 없습니다.
      {m.trialExpiresAt && ` ${formatDate(m.trialExpiresAt)}에 자동으로 지워집니다.`}{' '}
      <button className="link" onClick={() => void reset().catch((e: Error) => noticeDialog(e.message))}>
        체험 초기화
      </button>
    </div>
  );
}

function AreaWork({ m, space, picker }: { m: MembershipView; space: Space; picker?: ReactNode }) {
  const menu = menuFor(m);
  const [pos, setPos] = useState(() => initial(menu));
  const inline = menu.items.filter((i) => !elsewhere(i, space));
  // 한 주소 체계에서는 상품 런칭·캠페인 업무도 이 화면이라, 그 업무를 열면 탭도 상품 런칭·캠페인
  const openItem = menu.items.find((i) => i.id === pos.item);
  useTabBrand(openItem?.space ?? kindSpace[m.kind]);

  // 같은 업무라도 거르기 조건·열 기록을 새로 받으면 목록을 다시 그린다(목록은 처음 그릴 때 주소를 읽는다)
  const [seq, setSeq] = useState(0);
  const open = (to: string | WorkTarget) => {
    const { item: itemId, query } = typeof to === 'string' ? { item: to, query: undefined } : to;
    const item = menu.items.find((i) => i.id === itemId);
    if (item && elsewhere(item, space)) {
      window.location.assign(outHref(item, m));
      return;
    }
    const area = areaOf(menu, itemId);
    if (!area) return;
    // 다른 업무로 옮길 때는 이전에 남긴 목록 거르기 조건(?이름.키=)을 지운다. 홈의 '처리할 일'·알림 건수와 다른 목록(예: 처리함)이 열리지 않게
    if (itemId !== pos.item || query) clearListQueries();
    if (query) {
      const q = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(query)) q.set(k, v);
      window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}${window.location.hash}`);
      setSeq((n) => n + 1);
    }
    setPos({ area, item: itemId });
    window.scrollTo({ top: 0 });
  };
  const openArea = (area: string) => {
    if (area === HOME) return setPos({ area: HOME, item: null });
    const first = menu.areas.find((a) => a.id === area)?.list.find((i) => !elsewhere(i, space));
    setPos({ area, item: first?.id ?? null });
  };
  useEffect(() => writeUrl(pos.area, pos.item), [pos]);
  // 휴대폰에서 가로로 넘치는 영역·세부 업무 줄: 고른 탭이 보이게 옮긴다
  useEffect(() => revealSelectedTabs(), [pos.area, pos.item]);
  // 다른 화면이 업무를 바꿔 달라고 할 때(알림, 매장 PC → 엑셀로 추가 등)
  useEffect(() => {
    const go = (e: Event) => open((e as CustomEvent<string | WorkTarget>).detail);
    window.addEventListener('o4o:tab', go);
    return () => window.removeEventListener('o4o:tab', go);
  });

  const area = menu.areas.find((a) => a.id === pos.area);
  const current = menu.items.find((i) => i.id === pos.item && !elsewhere(i, space));
  const subs = pos.area === MANAGE ? menu.manage.list : (area?.list ?? []);
  const canBilling = inline.some((i) => i.id === 'billing');

  return (
    <div className="page">
      <OrgHead m={m} picker={picker} />
      <Limited m={m} onBilling={canBilling ? () => open('billing') : undefined} />
      <TrialBand m={m} />
      <div className="area-bar">
        <div className="area-tabs" role="tablist" aria-label="업무 영역">
          {[{ id: HOME, label: menu.home, short: '홈' }, ...menu.areas].map((a) => (
            <button key={a.id} role="tab" aria-label={a.label} aria-selected={pos.area === a.id} className={pos.area === a.id ? 'is-active' : ''} onClick={() => openArea(a.id)}>
              <span className="lbl-long">{a.label}</span>
              <span className="lbl-short" aria-hidden="true">
                {a.short}
              </span>
            </button>
          ))}
        </div>
        {menu.manage.list.length > 0 && (
          <Dropdown label={
              <>
                ⚙ <span className="lbl-long">{menu.manage.label}</span>
                <span className="lbl-short">관리</span> ▾
              </>
            } title={menu.manage.label} className={`dd-manage ${pos.area === MANAGE ? 'is-active' : ''}`}>
            {menu.manage.list.map((i) => (
              <button key={i.id} type="button" role="menuitem" className="dd-item" aria-current={pos.item === i.id ? 'page' : undefined} onClick={() => open(i.id)}>
                <span className="dd-item-label">{i.label}</span>
              </button>
            ))}
          </Dropdown>
        )}
      </div>
      {pos.area !== HOME && subs.length > 0 && (
        <div className="item-bar" role="tablist" aria-label={pos.area === MANAGE ? menu.manage.label : `${area?.label ?? ''} 세부 업무`}>
          {subs.map((i) =>
            elsewhere(i, space) ? (
              <a key={i.id} className="item-link" href={outHref(i, m)}>
                {i.label} →
              </a>
            ) : (
              <button key={i.id} role="tab" aria-selected={i.id === current?.id} className={i.id === current?.id ? 'is-active' : ''} onClick={() => open(i.id)}>
                {i.label}
              </button>
            ),
          )}
        </div>
      )}
      {pos.area === HOME ? (
        <OrgHome m={m} menu={menu} space={space} open={open} inline={inline.map((i) => i.id)} />
      ) : current ? (
        <div className="area-body" key={seq}>
          {current.render(m)}
        </div>
      ) : (
        <p className="lead">이 역할로 할 수 있는 업무가 아직 없습니다.</p>
      )}
    </div>
  );
}

/** 사업체 홈: 처리할 일·첫 사용 안내(기존 API)와 영역별 업무 바로 가기. 새 통계는 만들지 않는다 */
function OrgHome({ m, menu, space, open, inline }: { m: MembershipView; menu: Menu; space: Space; open: (to: string | WorkTarget) => void; inline: string[] }) {
  return (
    <div className="stack org-home">
      <section aria-label="처리할 일">
        <h2 className="h-sub">처리할 일</h2>
        <HomeSignals m={m} tabs={inline} onOpen={open} empty={<p className="muted small">지금 바로 처리할 일이 없습니다.</p>} />
      </section>
      {serviceKey() === 'retailtok' && <HomeConnections signedIn me={{ memberships: [m] }} />}
      <OrgStartCard m={m} tabs={inline} onOpen={open} />
      <section aria-label="업무 바로 가기">
        <h2 className="h-sub">업무 바로 가기</h2>
        <div className="area-cards">
          {menu.areas.map((a) => (
            <div key={a.id} className="card area-card">
              <h3>{a.label}</h3>
              <div className="chips">
                {a.list.map((i) =>
                  elsewhere(i, space) ? (
                    <a key={i.id} className="chip" href={outHref(i, m)}>
                      {i.label} →
                    </a>
                  ) : (
                    <button key={i.id} type="button" className="chip" onClick={() => open(i.id)}>
                      {i.label}
                    </button>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
        {serviceKey() !== 'retailtok' && <ChatGptConnect variant="brief" signedIn />}
      </section>
    </div>
  );
}

/** 상품 런칭·캠페인 공간의 사업체 업무: 그 공간의 항목만 */
function SpaceWork({ m, items, picker }: { m: MembershipView; items: MenuItem[]; picker?: ReactNode }) {
  const [id, setId] = useState(() => items[0]?.id);
  const current = items.find((i) => i.id === id) ?? items[0];
  useTabBrand(current?.space ?? null);
  return (
    <div className="page">
      <OrgHead m={m} picker={picker} />
      <Limited m={m} />
      <TrialBand m={m} />
      {items.length > 1 && (
        <div className="item-bar" role="tablist" aria-label="세부 업무">
          {items.map((i) => (
            <button key={i.id} role="tab" aria-selected={i.id === current?.id} className={i.id === current?.id ? 'is-active' : ''} onClick={() => setId(i.id)}>
              {i.label}
            </button>
          ))}
        </div>
      )}
      {current ? current.render(m) : <p className="lead">이 역할로 이 공간에서 할 수 있는 업무가 없습니다. 경영자·관리자가 이용합니다.</p>}
    </div>
  );
}
