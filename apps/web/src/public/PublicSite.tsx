import { policyKindLabel, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { useLoad } from '../ui';
import { roles, workAreas, type RoleKey } from './content';

/*
 * 대표 서비스 공개 화면 (약국 O4O neture 홈 구성 계승):
 * 상단(로고·안내 메뉴·로그인/내 작업공간) → 소개 → "어떤 일로 오셨나요?" 역할 카드 → 업무 소개 → AI → 시작 순서 → 하단(약관·사업자 정보).
 * 역할 카드는 역할별 시작 화면(/start/:role)으로 이어지고, 거기서 가입·사업 참여로 들어간다.
 */

const go = (href: string) => (e: React.MouseEvent) => {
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

export function PublicLayout({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const nav = [
    ['/start/store', '전문매장'],
    ['/start/supplier', '공급자'],
    ['/start/cooperative', '협동조합·협력'],
    ['/start/creator', '크리에이터'],
    ['/ai', 'AI 활용'],
  ];
  return (
    <div className="pub">
      <header className="pub-head">
        <Link href="/about" className="brand pub-brand">
          O4O <span>Retail</span>
        </Link>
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
            <a className="btn btn-primary btn-sm" href="/">
              내 작업공간
            </a>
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

const profileLabels: [string, string][] = [
  ['companyName', '상호'],
  ['representative', '대표자'],
  ['bizNo', '사업자등록번호'],
  ['mailOrderNo', '통신판매업 신고번호'],
  ['address', '주소'],
  ['phone', '고객센터'],
  ['email', '이메일'],
  ['privacyOfficer', '개인정보 보호책임자'],
  ['hosting', '호스팅'],
];

export function PublicFooter() {
  const profile = useLoad(() => api<Record<string, string>>('/api/public/legal-profile'), []);
  const items = profileLabels.filter(([k]) => profile.data?.[k]);
  return (
    <footer className="pub-foot">
      <nav className="pub-foot-links">
        <Link href="/terms">이용약관</Link>
        <Link href="/privacy">
          <strong>개인정보처리방침</strong>
        </Link>
        <Link href="/about">서비스 소개</Link>
      </nav>
      {/* 사업자 정보는 운영자가 입력한 값만 보인다 */}
      {!!items.length && (
        <p className="pub-foot-info">
          {items.map(([k, label]) => (
            <span key={k}>
              {label} {profile.data![k]}
            </span>
          ))}
        </p>
      )}
      <p className="pub-foot-info">O4O Retail 은 대금을 받거나 정산하지 않습니다. 펀딩 입금·캠페인 보상은 당사자 사이에서 이뤄집니다.</p>
    </footer>
  );
}

export function HomePage({ signedIn }: { signedIn: boolean }) {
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
          엑셀로 상품을 정리하고, 거래명세서는 사진으로 쓰고, 상품 안내는 QR·TV·홈페이지로 내보냅니다. 공급자와는 모집·펀딩·캠페인으로 함께 움직이고, AI 에게는 내 권한 안에서 일을 맡깁니다.
        </p>
        <div className="row-actions">
          {signedIn ? (
            <a className="btn btn-primary" href="/">
              내 작업공간으로
            </a>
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
        </div>
      </section>

      <section className="pub-section">
        <h2>어떤 일로 오셨나요?</h2>
        <div className="pub-cards">
          {roles.map((r) => (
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
          AI 활용 안내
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
  const target = role === 'creator' ? '/?go=creator' : `/?apply=${role}`;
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
          {r.now.map((w) => (
            <div key={w.title} className="pub-card">
              <strong>{w.title}</strong>
              <span>{w.body}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="pub-section">
        <h2>함께 하는 일</h2>
        <div className="pub-grid">
          {r.more.map((w) => (
            <div key={w.title} className="pub-card">
              <strong>{w.title}</strong>
              <span>{w.body}</span>
            </div>
          ))}
        </div>
      </section>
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
        <h2>외부 AI 연결 (ChatGPT·Claude 등)</h2>
        <div className="pub-grid">
          <div className="pub-card">
            <strong>연결 방법</strong>
            <span>로그인 후 ‘AI 연결’ 메뉴의 주소를 AI 앱의 커넥터(MCP)로 추가하고, 동의 화면에서 허용할 업무 범위를 고릅니다.</span>
          </div>
          <div className="pub-card">
            <strong>맡길 수 있는 일</strong>
            <span>운영 요약·매입 분석, 상품 찾기·엑셀 상품 대조, 상품 AI 자료 제출, 공급 상품 확인·등록, 거래명세서 사진 초안, 콘텐츠 초안, 판매 매장 모집 확인·신청, 주문 초안, 지정 매장 PC 업무 요청.</span>
          </div>
          <div className="pub-card">
            <strong>AI 가 하지 않는 일</strong>
            <span>공개(QR·홈페이지), 거래장 확정, 실제 발주·결제, 펀딩 참여, 캠페인 진행, PC 의 웹 열기·프로그램 실행 확인은 사람이 화면에서 합니다.</span>
          </div>
          <div className="pub-card">
            <strong>연결 해제</strong>
            <span>‘AI 연결’ 메뉴에서 끊으면 바로 막힙니다. 역할이 바뀌면 다음 요청부터 새 권한이 적용됩니다.</span>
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
        <p>콘텐츠·이미지·영상·홈페이지 제작은 이용자가 쓰는 외부 AI 에서 하고, O4O Retail 은 그 결과를 안전하게 정리해 등록·공개합니다.</p>
        <a className="btn btn-primary" href={signedIn ? '/?go=ai' : '/signup'}>
          {signedIn ? 'AI 연결하러 가기' : '회원가입하고 연결하기'}
        </a>
      </section>
    </PublicLayout>
  );
}

interface PolicyDoc {
  kind: PolicyKind;
  version: number;
  title: string;
  content: string;
  effectiveDate: string;
  history: { version: number; effectiveDate: string; changeReason: string }[];
}

export function PolicyPage({ kind, signedIn }: { kind: PolicyKind; signedIn: boolean }) {
  const [doc, setDoc] = useState<PolicyDoc | null | 'missing'>(null);
  useEffect(() => {
    api<PolicyDoc>(`/api/public/policies/${kind}`).then(setDoc, () => setDoc('missing'));
  }, [kind]);
  return (
    <PublicLayout signedIn={signedIn}>
      <article className="pub-section pub-doc">
        <h1>{policyKindLabel[kind]}</h1>
        {doc === 'missing' && <p className="muted">게시된 문서가 아직 없습니다.</p>}
        {doc && doc !== 'missing' && (
          <>
            <p className="small muted">
              제{doc.version}판 · 시행일 {doc.effectiveDate}
            </p>
            <div className="pre">{doc.content}</div>
            {doc.history.length > 1 && (
              <details>
                <summary className="small">변경 이력</summary>
                <ul className="small">
                  {doc.history.map((h) => (
                    <li key={h.version}>
                      제{h.version}판 · {h.effectiveDate} {h.changeReason && `· ${h.changeReason}`}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </article>
    </PublicLayout>
  );
}
