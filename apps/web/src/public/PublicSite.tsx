import { BrandMark, MainHomeLink } from '../brand';
import {
  PUBLIC_INQUIRY_PRIVACY_NOTICE,
  publicInquiryKindLabel,
  publicInquiryKinds,
  type PublicInquiryKind,
  policyAudienceLabel,
  participationAudiences,
  policyAudiences,
  policyChangeTypeLabel,
  policyKindLabel,
  policyPath,
  policyPhaseLabel,
  type PolicyAudience,
  type PolicyKind,
  collaboratorTypes,
} from '@o4o-retail/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiFailure, api, policyApi, type Me, type PolicyBrief } from '../api';
import type { PublicGuideVideo } from '@o4o-retail/shared';
import { DataTable, useLoad } from '../ui';
import { ChatGptConnect } from '../parts/ChatGptConnect';
import { GuideVideoList } from '../parts/GuideVideoList';
import { HomeConnections } from '../parts/HomeConnections';
import { adminOnly, apexHref, serviceName, spaceOff, subscriptionOffered } from '../site';
import { PlaceLink, UserMenus } from '../shell/TopBar';
import { placesOf, sharedHref } from '../shell/places';
import { roles, workAreas, type RoleKey } from './content';
import type { SpaceKey } from '@o4o-retail/shared';

/** 이 서비스에서 끈 업무 공간(offSpaces)의 안내는 공개 시작 화면에 내지 않는다(retailtok 의 상품 런칭·캠페인, 대표자 결정 2026-12-17) */
const shown = <T extends { space?: SpaceKey }>(items: T[]) => items.filter((x) => !x.space || !spaceOff(x.space));
/** 공개 시작 화면을 내는 역할인지(크리에이터는 캠페인 공간을 끈 서비스에서 내지 않는다) */
export const roleShown = (key: RoleKey) => shown(roles).some((r) => r.key === key);

/*
 * 대표 서비스 공개 화면 (약국 O4O neture 홈 구성 계승):
 * 상단(로고·안내 메뉴·로그인/내 작업공간) → 소개 → "어떤 일로 오셨나요?" 역할 카드 → 업무 소개 → AI → 시작 순서 → 하단(약관·사업자 정보).
 * 역할 카드는 역할별 시작 화면(/start/:role)으로 이어지고, 거기서 가입·사업 참여로 들어간다.
 */

/** 같은 화면 안 이동(새로 읽지 않음). 새 탭 열기(Ctrl·⌘)는 브라우저에 맡긴다 */
export const go = (href: string) => (e: React.MouseEvent) => {
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  window.history.pushState(null, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
};

export function Link({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} className={className} onClick={go(href)}>
      {children}
    </a>
  );
}

/** 로그인 후 대표 홈 상단: 서비스 전환 · My Home · 계정 메뉴(관리자 링크 없음) */
function SignedMenus() {
  const me = useLoad(() => api<Me>('/api/me'), []);
  if (!me.data) return <span className="pub-nav-wait" aria-hidden="true" />;
  return <UserMenus me={me.data} />;
}

/** 로그인 후 대표 홈 본문: 내 업무 공간 바로 가기(가입한 사업체 먼저). 개인 기능은 My Home 에서 */
function MyEntryPanel({ me }: { me: Me | null }) {
  if (!me) return null;
  const places = placesOf(me);
  const orgs = places.filter((p) => p.group === '내 사업체');
  return (
    <section className="pub-section my-entry" aria-label="내 업무 공간">
      <h2>내 업무 공간</h2>
      <div className="place-grid">
        {(orgs.length ? places : places.filter((p) => p.group === '함께 쓰는 공간')).map((p) => (
          <div key={p.key} className="place-card">
            <PlaceLink p={p} className="place-link" />
          </div>
        ))}
      </div>
      {!orgs.length && (
        <p className="muted">
          참여 중인 사업체가 없습니다. <a href="/my/services#apply">사업 참여 신청</a>을 하거나 경영자의 초대를 받아 시작하세요.
        </p>
      )}
    </section>
  );
}

export function PublicLayout({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const nav = [
    ['/start/store', '전문매장'],
    ['/start/supplier', '공급자'],
    ['/start/cooperative', '협동조합'],
    ['/partners', '협업체 사업'],
    ...(roleShown('creator') ? ([['/start/creator', '크리에이터']] as const) : []),
    ['/ai', 'AI 활용'],
    ...(subscriptionOffered() ? ([['/pricing', '이용요금']] as const) : []),
  ];
  return (
    <div className="pub">
      <header className="pub-head">
        <Link href="/about" className="brand pub-brand" aria-label={serviceName()}>
          <BrandMark />
        </Link>
        {!['/', '/about'].includes(window.location.pathname) && <MainHomeLink />}
        <button className="pub-menu-btn" aria-expanded={open} aria-label="메뉴" onClick={() => setOpen(!open)}>
          ☰
        </button>
        <nav className={`pub-nav ${open ? 'is-open' : ''}`} aria-label="서비스 안내" onClick={() => setOpen(false)}>
          {nav.map(([href, label]) => (
            <Link key={href} href={href!}>
              {label}
            </Link>
          ))}
          <span className="pub-nav-gap" />
          {signedIn ? (
            <SignedMenus />
          ) : (
            <>
              <a className="btn btn-sm" href="/login">
                로그인
              </a>
              <a className="btn btn-primary btn-sm" href="/signup">
                회원가입
              </a>
            </>
          )}
        </nav>
      </header>
      <main className="pub-main">{children}</main>
      <PublicFooter />
    </div>
  );
}

/** 하단 사업자 정보 3열: 좌측 사업자 · 중앙 사업장·책임자 · 우측 고객센터. 값은 운영자가 ‘운영 관리 → 사업자 정보’에 입력한 것만 보인다 */
const footColumns: { key: string; title: string; rows: [string, string][] }[] = [
  {
    key: 'biz',
    title: '사업자 정보',
    rows: [
      ['companyName', '회사명'],
      ['representative', '대표자'],
      ['bizNo', '사업자등록번호'],
      ['mailOrderNo', '통신판매업 신고번호'],
    ],
  },
  {
    key: 'place',
    title: '사업장',
    rows: [
      ['address', '사업장 주소'],
      ['privacyOfficer', '개인정보 보호책임자'],
      ['hosting', '호스팅 제공자'],
    ],
  },
  {
    key: 'support',
    title: '고객센터',
    rows: [
      ['phone', '전화'],
      ['fax', '팩스'],
      ['email', '이메일'],
      ['supportHours', '운영시간'],
    ],
  },
];

/** 공정거래위원회 사업자정보 확인 주소 (통신판매업 신고 조회) */
const bizInfoUrl = (bizNo: string) => `https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${bizNo.replace(/\D/g, '')}`;

export function useLegalProfile() {
  return useLoad(() => api<Record<string, string>>('/api/public/legal-profile'), []);
}

export function PublicFooter() {
  const profile = useLegalProfile();
  const data = profile.data ?? {};
  const bizNo = data.bizNo;
  const value = (k: string) => {
    const v = data[k]!;
    if (k === 'phone') return <a href={`tel:${v.replace(/[^\d+]/g, '')}`}>{v}</a>;
    if (k === 'email') return <a href={`mailto:${v}`}>{v}</a>;
    return v;
  };
  return (
    <footer className="pub-foot">
      <nav className="pub-foot-links" aria-label="약관 및 서비스 안내">
        <Link href={policyPath.terms}>이용약관</Link>
        <Link href={policyPath.privacy}>
          <strong>개인정보처리방침</strong>
        </Link>
        {subscriptionOffered() && <Link href={policyPath.refund}>해지·환불 정책</Link>}
        <Link href={policyPath.participation}>사업 참여 약관</Link>
        {subscriptionOffered() && <Link href="/pricing">이용요금</Link>}
        <Link href="/support">고객센터</Link>
        <Link href="/about">서비스 소개</Link>
      </nav>
      <div className="pub-foot-cols">
        {footColumns.map((col) => {
          const rows = col.rows.filter(([k]) => data[k]);
          const showBizLink = col.key === 'biz' && !!bizNo;
          if (!rows.length && !showBizLink) return <div key={col.key} className="pub-foot-col" aria-hidden="true" />;
          return (
            <dl key={col.key} className="pub-foot-col" aria-label={col.title}>
              {rows.map(([k, label]) => (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>{value(k)}</dd>
                </div>
              ))}
              {showBizLink && (
                <div>
                  <dt className="sr-only">사업자정보확인</dt>
                  <dd>
                    <a href={bizInfoUrl(bizNo)} target="_blank" rel="noopener noreferrer">
                      사업자정보확인 ↗
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          );
        })}
      </div>
      {profile.error ? <LoadRetry what="사업자 정보" load={profile} /> : null}
      <p className="pub-foot-note">
        {subscriptionOffered()
          ? `${serviceName()} 이 받는 결제는 매장 이용료(월 구독)뿐입니다. `
          : `${serviceName()} 은 이용료를 받지 않습니다. `}
        B2B 발주 대금·상품 런칭 참여금액 입금·캠페인 보상은 매장·공급자 등 당사자 사이에서 직접 주고받으며, {serviceName()} 은 이를 받거나 정산하지 않습니다.
      </p>
      <p className="pub-foot-copy">COPYRIGHT © {data.companyName ?? serviceName()} ALL RIGHTS RESERVED.</p>
    </footer>
  );
}

/**
 * 업무 공간(매장·공급자·협동조합·커뮤니티·상품 런칭·캠페인·운영 관리) 하단의 작은 사업자 표기.
 * 관리자 화면에 등록한 사업자 정보를 그대로 쓴다(따로 입력·하드코딩하지 않는다). 약관은 대표 주소로 연결한다.
 */
export function WorkFooter() {
  const profile = useLegalProfile();
  const d = profile.data ?? {};
  const parts = [
    d.companyName,
    d.representative && `대표 ${d.representative}`,
    d.bizNo && `사업자등록번호 ${d.bizNo}`,
    d.mailOrderNo && `통신판매업 ${d.mailOrderNo}`,
    d.address,
    d.phone && `고객센터 ${d.phone}`,
    d.email,
  ].filter(Boolean);
  return (
    <footer className="work-foot">
      <nav aria-label="약관">
        <a href={apexHref(policyPath.terms)}>이용약관</a>
        <a href={apexHref(policyPath.privacy)}>
          <strong>개인정보처리방침</strong>
        </a>
        {/* 구독이 없는 서비스(retailtok)는 해지·환불 정책이 없다 */}
        {subscriptionOffered() && <a href={apexHref(policyPath.refund)}>해지·환불 정책</a>}
        <a href={apexHref('/support')}>고객센터</a>
      </nav>
      {parts.length > 0 && <p>{parts.join(' · ')}</p>}
    </footer>
  );
}

/** 공개 화면 자료를 못 불러왔을 때: 빈 값처럼 보이지 않게 알리고 다시 시도하게 한다 */
function LoadRetry({ what, load }: { what: string; load: { loading: boolean; reload: () => Promise<void> } }) {
  return (
    <p className="pub-load-error" role="alert">
      {what}를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.{' '}
      <button className="btn btn-sm" disabled={load.loading} onClick={() => void load.reload()}>
        {load.loading ? '다시 불러오는 중…' : '다시 시도'}
      </button>
    </p>
  );
}

export function HomePage({ signedIn }: { signedIn: boolean }) {
  const me = useLoad<Me | null>(() => signedIn ? api<Me>('/api/me') : Promise.resolve(null), [signedIn]);
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero">
        <p className="pub-eyebrow">전문매장 · 공급자 · 협동조합 · 크리에이터</p>
        <h1>
          매장 업무는 가볍게,
          <br />
          공급자와의 협력은 가깝게
        </h1>
        <p className="pub-lead">
          엑셀로 상품을 정리하고, 거래명세서는 사진으로 쓰고, 상품 안내는 QR·TV·홈페이지로 내보냅니다. 공급자와는 모집·상품 런칭·캠페인으로 함께 움직이고, AI 에게는 내 권한 안에서 일을 맡깁니다.
        </p>
        <div className="row-actions">
          {signedIn ? (
            <>
              {adminOnly() && (
                <a className="btn btn-primary" href="/work">
                  내 매장
                </a>
              )}
              <a className={adminOnly() ? 'btn' : 'btn btn-primary'} href="/my">
                My Home
              </a>
            </>
          ) : (
            <>
              <a className="btn btn-primary" href="/signup">
                무료로 회원가입
              </a>
              <a className="btn" href="/login">
                로그인
              </a>
            </>
          )}
          <a className="btn" href="/find">
            매장 찾기
          </a>
          <a className="btn" href="/guide/videos">
            영상 가이드
          </a>
        </div>
      </section>

      <HomeConnections signedIn={signedIn} me={signedIn && !me.error ? me.data : null} />

      {signedIn && <MyEntryPanel me={me.data} />}

      <section className="pub-section">
        <h2>어떤 일로 오셨나요?</h2>
        <div className="pub-cards">
          {shown(roles).map((r) => (
            <Link key={r.key} href={`/start/${r.key}`} className="pub-card pub-card-link">
              <strong>{r.label}</strong>
              <span>{r.headline}</span>
              <small className="muted">{r.who}</small>
            </Link>
          ))}
        </div>
      </section>

      <section className="pub-section">
        <h2>여기서 하는 일</h2>
        <div className="pub-grid">
          {workAreas.map((w) => (
            <div key={w.title} className="pub-card">
              <strong>{w.title}</strong>
              <span>{w.body}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="pub-section pub-band">
        <h2>AI 는 내 권한 안에서만</h2>
        <p>
          외부 AI(ChatGPT·Claude 등)를 연결하면 화면과 같은 업무 기능을 같은 권한 검사로 씁니다. AI 는 초안까지만 만들고, 공개·확정·발주는 사람이 화면에서 확인합니다. 연결은 언제든 끊을 수 있습니다.
        </p>
        <Link href="/ai" className="btn">
          AI 활용·ChatGPT 연결 안내
        </Link>
      </section>

      <section className="pub-section">
        <h2>시작하는 순서</h2>
        <ol className="pub-steps">
          <li>
            <strong>회원가입</strong> 이메일로 가입하고 약관에 동의합니다.
          </li>
          <li>
            <strong>사업 참여 신청</strong> 매장·공급자·협동조합 가운데 고릅니다. 크리에이터는 신청 없이 프로필만 만듭니다.
          </li>
          <li>
            <strong>운영자 승인</strong> 승인되면 작업공간이 열립니다. 직원은 경영자가 초대합니다.
          </li>
          <li>
            <strong>업무 시작</strong> 역할에 맞는 메뉴만 보입니다.
          </li>
        </ol>
      </section>
    </PublicLayout>
  );
}

export function RoleStartPage({ role, signedIn }: { role: RoleKey; signedIn: boolean }) {
  const r = roles.find((x) => x.key === role) ?? roles[0]!;
  const target = role === 'creator' ? (spaceOff('campaign') ? '/my' : sharedHref('campaign')) : `/my/services?apply=${role}#apply`;
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">{r.label}</p>
        <h1>{r.headline}</h1>
        <p className="pub-lead">{r.who}</p>
      </section>
      <section className="pub-section">
        <h2>{role === 'creator' ? '프로필만 만들면 바로' : '승인되면 바로 하는 일'}</h2>
        <div className="pub-grid">
          {shown(r.now).map((w) => (
            <div key={w.title} className="pub-card">
              <strong>{w.title}</strong>
              <span>{w.body}</span>
            </div>
          ))}
        </div>
      </section>
      {shown(r.more).length > 0 && (
        <section className="pub-section">
          <h2>함께 하는 일</h2>
          <div className="pub-grid">
            {shown(r.more).map((w) => (
              <div key={w.title} className="pub-card">
                <strong>{w.title}</strong>
                <span>{w.body}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="pub-section pub-band">
        <h2>시작하는 순서</h2>
        <ol className="pub-steps">
          {r.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <a className="btn btn-primary" href={signedIn ? target : `/signup?next=${encodeURIComponent(target)}`}>
          {r.cta}
        </a>
      </section>
    </PublicLayout>
  );
}

export function AiGuidePage({ signedIn }: { signedIn: boolean }) {
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">AI 활용</p>
        <h1>AI 에게 맡기고, 확인은 사람이</h1>
        <p className="pub-lead">AI 는 연결한 사용자 본인의 권한으로만 일합니다. 화면과 같은 업무 기능·권한 검사를 거칩니다.</p>
      </section>
      <section className="pub-section">
        <ChatGptConnect variant="public" signedIn={signedIn} />
      </section>
      <section className="pub-section">
        <h2>외부 AI 연결 (ChatGPT·Claude 등)</h2>
        <div className="pub-grid">
          <div className="pub-card">
            <strong>연결과 동의</strong>
            <span>AI 앱에서 연결을 시작하면 {serviceName()} 로그인·동의 화면이 열립니다. 연결할 계정과 요청한 AI 서비스를 확인하고 ‘허용’하면, 내 역할로 할 수 있는 업무가 연결됩니다.</span>
          </div>
          <div className="pub-card">
            <strong>맡길 수 있는 일</strong>
            <span>오늘 할 일, 공통 상품 찾기·판매 상품 등록·판매가 바꾸기, 발주 목록·발주 초안, 거래명세서 사진 정리, 매장 글 초안. 연결한 AI 에 따라 할 수 있는 일이 더 있을 수 있고, My Home ‘AI 연결’에 업무별 예시가 있습니다.</span>
          </div>
          <div className="pub-card">
            <strong>AI 가 하지 않는 일</strong>
            <span>발주 보내기·결제, 공개(QR·홈페이지), 거래장 확정, 승인·거절은 사람이 {serviceName()} 화면에서 합니다. 매장 PC 의 웹 열기·창 입력도 사람이 화면에서 확인해야 실행됩니다.</span>
          </div>
          <div className="pub-card">
            <strong>연결 해제</strong>
            <span>My Home ‘AI 연결’에서 끊으면 바로 막힙니다. 역할이 바뀌면 다음 요청부터 새 권한이 적용됩니다.</span>
          </div>
        </div>
      </section>
      <section className="pub-section">
        <h2>작업공간 안의 AI 도우미</h2>
        <div className="pub-grid">
          <div className="pub-card">
            <strong>묻고 찾기</strong>
            <span>상품·거래장·공급 현황을 말로 묻고 요약을 받습니다. 음성으로 묻고 들을 수도 있습니다.</span>
          </div>
          <div className="pub-card">
            <strong>확인 후 실행</strong>
            <span>등록·변경이 필요한 일은 AI 가 내용을 보여 주고, 사용자가 확인을 눌러야 실행됩니다.</span>
          </div>
        </div>
      </section>
      <section className="pub-section pub-band">
        <p>콘텐츠·이미지·영상·홈페이지 제작은 이용자가 쓰는 외부 AI 에서 하고, {serviceName()} 은 그 결과를 안전하게 정리해 등록·공개합니다.</p>
        <a className="btn btn-primary" href={signedIn ? '/my/ai' : '/signup?next=%2Fmy%2Fai'}>
          {signedIn ? 'AI 연결 화면으로' : '회원가입하고 연결 준비하기'}
        </a>
      </section>
    </PublicLayout>
  );
}


interface PricingView {
  planName: string;
  priceWon: number | null;
  nextPrice: { amountWon: number; effectiveFrom: string } | null;
  vatIncluded: boolean;
  retryDays: number;
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 이용요금·결제 방식·해지 안내 (로그인 없이). 금액은 운영자가 정한 값만 보인다. */
export function PricingPage({ signedIn }: { signedIn: boolean }) {
  const pricing = useLoad(() => api<PricingView>('/api/public/pricing'), []);
  const p = pricing.data;
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">이용요금</p>
        <h1>매장 하나에 월 이용료 하나</h1>
        <p className="pub-lead">기능별 추가 요금 없이 한 가지 상품만 있습니다. 매장(사업체) 단위로 매월 자동결제됩니다.</p>
      </section>
      <section className="pub-section">
        <div className="pub-cards">
          <div className="pub-card pub-price">
            <strong>{p?.planName ?? '기본 이용료'}</strong>
            <span className="pub-price-amount">
              {!p ? (pricing.error ? '가격을 불러오지 못했습니다' : '불러오는 중…') : p.priceWon === null ? '가격 안내 준비 중' : `${won(p.priceWon)} / 월`}
            </span>
            {p?.priceWon !== null && p?.vatIncluded && <small className="muted">부가가치세 포함 · 매장(사업체) 1곳 기준</small>}
            {p?.nextPrice && (
              <small className="muted">
                {new Date(p.nextPrice.effectiveFrom).toLocaleDateString('ko-KR')}부터 {won(p.nextPrice.amountWon)} / 월 (변경 예정, 시행 전 미리 알립니다)
              </small>
            )}
          </div>
          {pricing.error ? <LoadRetry what="이용요금" load={pricing} /> : null}
          <div className="pub-card">
            <strong>포함된 기능</strong>
            <span>상품 대조·취급상품, 사진 거래장, 콘텐츠·QR·매장 화면, B2B 발주·알림, 공급자 협력, 매장 PC 연결, 업무 AI·외부 AI 연결, 직원 계정</span>
          </div>
          <div className="pub-card">
            <strong>이용료가 없는 경우</strong>
            <span>공급자·협동조합·크리에이터 참여는 현재 이용료를 받지 않습니다. 지원사업 대상 매장은 지원 기간 동안 이용료가 청구되지 않습니다.</span>
          </div>
        </div>
      </section>
      <section className="pub-section">
        <h2>결제 방식</h2>
        <ul className="pub-list">
          <li>결제수단: 신용·체크카드 자동결제(토스페이먼츠). 매장 경영자가 작업공간의 ‘구독·결제’ 메뉴에서 카드를 등록합니다.</li>
          <li>첫 결제: 카드를 등록하면 그날부터 1개월 이용료가 바로 결제됩니다.</li>
          <li>다음 결제: 이용기간이 끝나는 날 다음 1개월 이용료가 같은 카드로 자동결제됩니다. 결제 내역은 ‘구독·결제’ 메뉴에서 봅니다.</li>
          <li>
            결제 실패: {p?.retryDays ?? 7}일 동안 매일 다시 시도하고 알려 드립니다. 그래도 결제되지 않으면 구독이 만료되어 업무 이용이 제한됩니다. 카드를 바꾸면 바로 다시 결제됩니다.
          </li>
          <li>
            구독이 없거나 만료되면: 로그인, 웹 화면의 기존 자료 조회·내보내기(자료 반환), 재구독·결제수단 변경, 해지·양도·탈퇴 신청은 할 수 있고, 발주·상품·콘텐츠 등록, 업무 AI·외부 AI 연결, 매장 PC 작업과 홈페이지·QR·TV·태블릿 공개 화면은 멈춥니다.
            자료와 공개 주소는 지우지 않고 보관하며, 다시 구독하면 이전 환경 그대로 이어서 씁니다.
          </li>
          <li>매장 서비스는 무료·유료 등급 없이 구독 하나로 모든 기능을 씁니다. 공급자·협업체(협동조합·상인회 등) 업무공간은 현재 이용료가 없습니다.</li>
          <li>{serviceName()} 은 매장 이용료 외의 대금(B2B 발주 대금·상품 런칭 참여금액 입금·캠페인 보상)을 받거나 정산하지 않습니다.</li>
        </ul>
      </section>
      <section className="pub-section pub-band">
        <h2>해지와 환불</h2>
        <ul className="pub-list">
          <li>해지: 경영자가 ‘구독·결제’ 메뉴에서 언제든 ‘기간 종료 후 해지’를 누르면 다음 결제가 일어나지 않습니다. 남은 기간까지는 그대로 씁니다. 기간이 끝나기 전에는 해지 예약을 취소할 수 있습니다.</li>
          <li>
            환불: 결제 취소·환불 기준과 절차는 <Link href={policyPath.refund}>해지·환불 정책</Link>을 따릅니다. 문의는 <Link href="/support">고객센터</Link>로 해 주세요.
          </li>
        </ul>
        <a className="btn btn-primary" href={signedIn ? '/my' : '/signup'}>
          {signedIn ? 'My Home 으로' : '회원가입하고 시작하기'}
        </a>
      </section>
    </PublicLayout>
  );
}

/** 고객센터: 연락처·운영시간 (운영자가 입력한 값) */
/** 협업체 사업 안내: 협동조합 외 협업체는 소개·문의만(전용 기능·주소 없음) */
export function PartnersPage({ signedIn }: { signedIn: boolean }) {
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">협업체 사업 안내</p>
        <h1>여러 매장이 함께 하는 사업을 {serviceName()} 위에서</h1>
        <p className="pub-lead">
          협동조합은 바로 이용할 수 있습니다. 그 밖의 협업체는 문의를 받아 상담한 뒤, 사업에 맞게 {serviceName()} 의 공통 기반을 묶어 구축합니다.
        </p>
      </section>
      <section className="pub-section">
        <h2>이런 협업체와 함께 합니다</h2>
        <div className="pub-grid">
          {collaboratorTypes.map((c) => (
            <div key={c.key} className="pub-card">
              <strong>{c.label}</strong>
              <span>{c.body}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="pub-section">
        <h2>공통 기반</h2>
        <ul className="pub-list">
          <li>회원 매장 관리: 참여 신청·승인·탈퇴, 가입기준 동의 기록</li>
          <li>공지·확인과 자료 공유: 회원 매장이 자기 매장 콘텐츠로 가져다 씀</li>
          <li>공급 조건: 공급자가 제안하고 운영진이 승인한 가격·배송 조건을 회원 매장 발주에 적용(대금은 당사자끼리 직접)</li>
          <li>커뮤니티 공간: 회원끼리 묻고 답하는 전용 게시판</li>
          <li>공개 콘텐츠·홈페이지: QR·TV·태블릿 안내, 검색엔진과 AI 가 읽기 쉬운 매장 홈페이지</li>
          <li>외부 AI 연결: 쓰고 있는 AI 로 콘텐츠·홈페이지를 만들어 등록</li>
        </ul>
      </section>
      <section className="pub-section pub-band">
        <h2>진행 순서</h2>
        <ol className="pub-steps">
          <li>아래 문의 남기기(협업체 사업 문의)</li>
          <li>상담: 참여 매장 규모·필요한 기능 확인</li>
          <li>사업에 맞는 협업체 구성과 운영 시작</li>
        </ol>
        <p className="muted">
          협동조합은 문의 없이 <Link href="/start/cooperative">협동조합 안내</Link>에서 바로 시작할 수 있습니다.
        </p>
      </section>
      <PublicInquiryForm initialKind="collaborator" />
    </PublicLayout>
  );
}

/** 영상 가이드(o4o-management #46): 이 서비스 운영자가 게시한 유튜브 이용 가이드. 로그인 없이 본다. 자동재생 없음 */
export function GuideVideosPage({ signedIn }: { signedIn: boolean }) {
  const list = useLoad(() => api<PublicGuideVideo[]>('/api/public/guide-videos'), []);
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">이용 안내</p>
        <h1>{serviceName()} 영상 가이드</h1>
        <p className="pub-lead">화면을 따라 하며 볼 수 있는 이용 안내 영상입니다. 영상은 YouTube 에서 재생됩니다.</p>
      </section>
      <section className="pub-section">
        {list.error ? <LoadRetry what="영상 가이드" load={list} /> : list.data ? <GuideVideoList items={list.data} /> : <p className="muted">불러오는 중…</p>}
      </section>
    </PublicLayout>
  );
}

export function SupportPage({ signedIn }: { signedIn: boolean }) {
  const profile = useLegalProfile();
  const d = profile.data;
  return (
    <PublicLayout signedIn={signedIn}>
      <section className="pub-hero pub-hero-sm">
        <p className="pub-eyebrow">고객센터</p>
        <h1>무엇을 도와드릴까요?</h1>
        <p className="pub-lead">{subscriptionOffered() ? '이용·결제·해지·환불 문의를 받습니다.' : '이용 문의를 받습니다.'}</p>
      </section>
      <section className="pub-section">
        {profile.error ? <LoadRetry what="고객센터 연락처" load={profile} /> : null}
        <div className="pub-cards">
          <div className="pub-card">
            <strong>전화</strong>
            <span>{d?.phone ? <a href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{d.phone}</a> : '준비 중'}</span>
            {d?.supportHours && <small className="muted">{d.supportHours}</small>}
          </div>
          <div className="pub-card">
            <strong>이메일</strong>
            <span>{d?.email ? <a href={`mailto:${d.email}`}>{d.email}</a> : '준비 중'}</span>
            <small className="muted">영업일 기준 1~2일 안에 답합니다.</small>
          </div>
          <div className="pub-card">
            <strong>작업공간 문의함</strong>
            <span>로그인한 뒤 ‘My Home → 문의·개선 요청’에서 문의하면 처리 상황을 화면에서 볼 수 있습니다.</span>
            <a className="btn btn-sm" href={signedIn ? '/' : '/login'}>
              {signedIn ? '작업공간으로' : '로그인'}
            </a>
          </div>
        </div>
      </section>
      <PublicInquiryForm initialKind={inquiryKindFromUrl()} />
      <section className="pub-section">
        <h2>자주 묻는 결제 질문</h2>
        <ul className="pub-list">
          {subscriptionOffered() ? (
            <>
              <li>
                이용료와 결제일은 <Link href="/pricing">이용요금</Link>에서, 해지·환불 기준은 <Link href={policyPath.refund}>해지·환불 정책</Link>에서 볼 수 있습니다.
              </li>
              <li>카드 변경·해지 예약은 매장 경영자가 작업공간 ‘구독·결제’ 메뉴에서 직접 합니다.</li>
            </>
          ) : (
            <li>{serviceName()} 은 이용료를 받지 않습니다.</li>
          )}
          <li>B2B 발주 대금은 {serviceName()} 이 받지 않으므로 해당 공급자에게 문의해 주세요.</li>
        </ul>
      </section>
    </PublicLayout>
  );
}

type PubDoc = PolicyBrief & { content: string; comparison: string; contentHash: string };
type PubPolicy = PubDoc & { upcoming: PolicyBrief | null; history: PolicyBrief[] };
interface PubDiff {
  from: PolicyBrief | null;
  to: PolicyBrief;
  comparison: string;
  lines: { op: 'same' | 'add' | 'del'; text: string }[];
}


/**
 * 약관 공개 화면: 지금 판(또는 ?version= 판) 원문, 시행 예정 판 안내, 모든 이전 판 목록·내려받기, 신구 비교(?compare=1).
 * 사업 참여 약관은 대상(?audience=)별로 따로 있다.
 */
export function PolicyPage({ kind, signedIn }: { kind: PolicyKind; signedIn: boolean }) {
  const q = new URLSearchParams(window.location.search);
  const [audience, setAudience] = useState<PolicyAudience>(() => {
    const a = q.get('audience') as PolicyAudience | null;
    if (a && (policyAudiences as readonly string[]).includes(a)) return a;
    return kind === 'participation' ? 'store' : 'all';
  });
  const [version, setVersion] = useState<number | null>(() => Number(q.get('version')) || null);
  const [compare, setCompare] = useState(q.get('compare') === '1');
  const main = useLoad(() => api<PubPolicy>(`/api/public/policies/${kind}${audience !== 'all' ? `?audience=${audience}` : ''}`), [kind, audience]);
  const shownVersion = version ?? (compare && main.data?.upcoming ? main.data.upcoming.version : (main.data?.version ?? null));
  const doc = useLoad(
    async () => (shownVersion && main.data && shownVersion !== main.data.version ? api<PubDoc>(policyApi({ kind, audience, version: shownVersion })) : (main.data ?? null)),
    [main.data, shownVersion],
  );
  const diff = useLoad(async () => (compare && shownVersion ? api<PubDiff>(policyApi({ kind, audience, version: shownVersion }, '/diff')) : null), [compare, shownVersion, kind, audience]);
  const d = doc.data;
  const pick = (v: number | null, cmp = false) => {
    setVersion(v);
    setCompare(cmp);
    window.scrollTo(0, 0);
  };
  return (
    <PublicLayout signedIn={signedIn}>
      <article className="pub-section pub-doc">
        <h1>{policyKindLabel[kind]}</h1>
        {kind === 'participation' && (
          <div className="tabs" role="tablist">
            {participationAudiences.map((a) => (
              <button key={a} role="tab" aria-selected={a === audience} className={a === audience ? 'is-active' : ''} onClick={() => (setAudience(a), pick(null))}>
                {policyAudienceLabel[a]}
              </button>
            ))}
          </div>
        )}
        {main.error instanceof ApiFailure && main.error.status === 404 ? (
          <p className="muted">게시된 문서가 아직 없습니다.</p>
        ) : main.error ? (
          <LoadRetry what="문서" load={main} />
        ) : main.loading && !main.data ? (
          <p className="muted" role="status">
            불러오는 중…
          </p>
        ) : null}
        {doc.error || diff.error ? <LoadRetry what="선택한 판" load={{ loading: doc.loading || diff.loading, reload: async () => void (await Promise.all([doc.reload(), diff.reload()])) }} /> : null}
        {main.data?.upcoming && main.data.upcoming.version !== shownVersion && (
          <div className="notice">
            <strong>
              개정 예정: 제{main.data.upcoming.version}판 · {main.data.upcoming.effectiveDate} 시행 ({policyChangeTypeLabel[main.data.upcoming.changeType]})
            </strong>
            <span className="small">개정 사유: {main.data.upcoming.changeReason}</span>
            <span>
              <button className="btn btn-sm" onClick={() => pick(main.data!.upcoming!.version, true)}>
                바뀐 내용 비교
              </button>
            </span>
          </div>
        )}
        {d && (
          <>
            <div className="policy-meta small muted">
              <span>
                제{d.version}판 · {policyPhaseLabel[d.phase]} · 적용 기간 {d.effectiveDate} ~ {d.effectiveTo ?? ''}
              </span>
              {d.changeType !== 'initial' && <span>· {policyChangeTypeLabel[d.changeType]} · 사유: {d.changeReason}</span>}
              <a href={policyApi(d, '/download')}>원문 내려받기</a>
              {d.changeType !== 'initial' && (
                <button className="btn-link" onClick={() => setCompare(!compare)}>
                  {compare ? '본문 보기' : '이전 판과 비교'}
                </button>
              )}
              {version !== null && (
                <button className="btn-link" onClick={() => pick(null)}>
                  지금 판 보기
                </button>
              )}
            </div>
            {compare && diff.data ? (
              <>
                <h2>
                  신구 비교: {diff.data.from ? `제${diff.data.from.version}판` : '이전 판 없음'} → 제{diff.data.to.version}판
                </h2>
                {diff.data.comparison && (
                  <div className="notice">
                    <strong>변경 내용 요약</strong>
                    <div className="pre small">{diff.data.comparison}</div>
                  </div>
                )}
                <div className="diff">
                  {diff.data.lines.map((l, i) => (
                    <div key={i} className={`d-${l.op}`}>
                      {l.text || ' '}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="pre">{d.content}</div>
            )}
          </>
        )}
        {main.data && main.data.history.length > 0 && (
          <section>
            <h2>모든 판</h2>
            <DataTable
              rows={main.data.history}
              rowKey={(h) => h.id}
              caption="모든 판"
              columns={[
                { key: 'v', header: '판', cell: (h) => `제${h.version}판 · ${policyPhaseLabel[h.phase]}` },
                { key: 'd', header: '적용 기간', cell: (h) => `${h.effectiveDate} ~ ${h.effectiveTo ?? ''}` },
                { key: 't', header: '구분', cell: (h) => `${policyChangeTypeLabel[h.changeType]}${h.changeReason ? ` · ${h.changeReason}` : ''}` },
              ]}
              menu={(h) => ({
                name: `제${h.version}판`,
                inline: { label: '보기', onClick: () => pick(h.version) },
                actions: [{ label: '내려받기', onClick: () => window.location.assign(policyApi(h, '/download')) }],
              })}
            />
          </section>
        )}
      </article>
    </PublicLayout>
  );
}

/** 로그인 전 도입·제휴 문의. 운영자가 메일·전화로 답한다(접수 1년 뒤 파기) */
/** 작업공간에서 '/support?kind=homepage' 처럼 문의 유형을 골라 둔 채 들어온다 */
function inquiryKindFromUrl(): PublicInquiryKind {
  const k = new URLSearchParams(window.location.search).get('kind');
  return (publicInquiryKinds as readonly string[]).includes(k ?? '') ? (k as PublicInquiryKind) : 'store';
}

function PublicInquiryForm({ initialKind = 'store' }: { initialKind?: PublicInquiryKind } = {}) {
  const empty = { kind: initialKind, companyName: '', contactName: '', email: '', phone: '', message: '', website: '' };
  const [f, setF] = useState(empty);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/public/inquiries', { method: 'POST', body: { ...f, agreePrivacy: agree } });
      setDone(true);
      setF(empty);
      setAgree(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '접수하지 못했습니다. 잠시 뒤 다시 시도하세요.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="pub-section" id="inquiry">
      <h2>도입·제휴 문의</h2>
      <p className="muted">가입 전이어도 문의할 수 있습니다. 적어 주신 연락처로 답을 드립니다.</p>
      {done ? (
        <div className="note note-info" role="status">
          문의를 접수했습니다. 영업일 기준 1~2일 안에 연락드리겠습니다.{' '}
          <button className="link" onClick={() => setDone(false)}>
            다른 문의 쓰기
          </button>
        </div>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            문의 종류
            <select value={f.kind} onChange={set('kind')}>
              {publicInquiryKinds.map((k) => (
                <option key={k} value={k}>
                  {publicInquiryKindLabel[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            회사·매장 이름
            <input required maxLength={100} value={f.companyName} onChange={set('companyName')} />
          </label>
          <label>
            담당자 이름
            <input required maxLength={50} value={f.contactName} onChange={set('contactName')} autoComplete="name" />
          </label>
          <label>
            이메일
            <input required type="email" maxLength={200} value={f.email} onChange={set('email')} autoComplete="email" />
          </label>
          <label>
            전화번호(선택)
            <input type="tel" maxLength={20} value={f.phone} onChange={set('phone')} autoComplete="tel" />
          </label>
          <label>
            문의 내용
            <textarea required minLength={5} maxLength={3000} rows={5} value={f.message} onChange={set('message')} />
          </label>
          {/* 자동 등록 막기: 사람에게 보이지 않는 칸 */}
          <input className="visually-hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} name="website" />
          <p className="muted small" id="inquiry-privacy">
            {PUBLIC_INQUIRY_PRIVACY_NOTICE}
          </p>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required aria-describedby="inquiry-privacy" />
            <span>개인정보 수집·이용에 동의합니다(필수)</span>
          </label>
          {error && (
            <div className="note note-error" role="alert">
              {error}
            </div>
          )}
          <button className="btn btn-primary" disabled={busy || !agree}>
            {busy ? '보내는 중…' : '문의 보내기'}
          </button>
        </form>
      )}
    </section>
  );
}
