import { Link } from 'react-router-dom';
import { ACCOUNT_CENTER, siteHost, siteUrl } from '@o4o-retail/web-shared/site';
import { hasContact, telHref, useSiteInfo } from '@o4o-retail/web-shared/siteInfo';
import { CHATGPT_ABILITIES, CHATGPT_MCP_URL } from '@/lib/chatgpt';

interface Track {
  id: string;
  title: string;
  steps: string[];
  link?: { label: string; href: string };
}

/** 역할별 시작 순서. 계정은 하나 — 매장 · 공급자 신청은 각 화면에서 따로 한다. */
const TRACKS: Track[] = [
  {
    id: 'store',
    title: '매장 경영자',
    steps: [
      '회원가입(이메일 확인)으로 계정을 만듭니다.',
      `매장 화면(${siteHost('store')})에서 상호 · 사업자등록번호 · 주소 · 사업자등록증을 넣어 매장 가입을 신청합니다.`,
      'K-Cosmetics 운영자가 확인한 뒤 승인합니다. 반려되면 사유를 보고 다시 신청할 수 있습니다.',
      '승인되면 공급 상품을 보고 장바구니에 담아 발주 · 결제합니다. 상품마다 매장용 설명 · 영상 · POP · QR 을 씁니다.',
    ],
    link: { label: '매장 화면으로', href: siteUrl('store') },
  },
  {
    id: 'supplier',
    title: '공급자',
    steps: [
      '회원가입(이메일 확인)으로 계정을 만듭니다.',
      `공급자 화면(${siteHost('supplier')})에서 공급자 등록을 합니다. 공급자 등록은 O4O(Neture) 공급자 공통입니다.`,
      '상품을 등록하고 화장품 매장 공급을 신청합니다. K-Cosmetics 운영자가 승인하면 매장에 보입니다.',
      '매장 주문을 받아 상품 준비 · 송장 · 배송 완료를 처리하고, 매장용 설명 · 영상을 올립니다.',
    ],
    link: { label: '공급자 화면으로', href: siteUrl('supplier') },
  },
  {
    id: 'member',
    title: '화장품 관련자(일반 회원)',
    steps: [
      '회원가입(이메일 확인)으로 계정을 만듭니다.',
      '내 계정에서 K-Cosmetics 이용을 신청합니다. 운영자 승인 뒤 이용할 수 있습니다.',
    ],
  },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: '다른 O4O 서비스 계정으로 로그인할 수 있나요?',
    a: 'O4O(Neture) 계정 하나로 로그인합니다. 이미 계정이 있으면 새로 가입하지 않고 로그인한 뒤 매장 가입 · 공급자 등록만 하면 됩니다.',
  },
  {
    q: '매장 가입 승인은 얼마나 걸리나요?',
    a: '운영자가 사업자 정보를 확인한 뒤 승인합니다. 결과는 매장 화면에서 볼 수 있고, 반려되면 사유가 함께 나옵니다.',
  },
  {
    q: '배송지는 어디로 가나요?',
    a: '매장 가입 때 낸 매장 주소로 갑니다. 도서 · 산간 배송비는 우편번호로 계산합니다.',
  },
  {
    q: '결제는 어떻게 하나요?',
    a: '발주를 확정하면 결제 창에서 결제합니다. 결제 전 주문은 주문 내역에서 다시 결제하거나 취소할 수 있습니다.',
  },
  {
    q: '매장 홍보 자료는 무엇이 있나요?',
    a: '공급자가 올린 매장용 설명 · 사이니지 영상을 상품마다 씁니다. 매장 화면으로 영상 재생, POP 인쇄, 손님용 상품 QR, 여러 상품을 묶은 재생 목록을 만들 수 있습니다.',
  },
  {
    q: '손님이 QR 을 찍으면 무엇이 보이나요?',
    a: '상품명 · 사진 · 화장품 정보 · 매장용 설명이 보입니다. 가격은 보이지 않습니다.',
  },
  {
    q: '비밀번호를 잊었어요.',
    a: '로그인 화면의 「비밀번호 찾기」에서 메일로 재설정합니다. 계정은 O4O(Neture) 계정 센터가 관리합니다.',
  },
];

/** 이용 안내 — 역할별 시작 순서 · 자주 묻는 질문 · 문의. 로그인 없이 본다. */
export function GuidePage() {
  const info = useSiteInfo();
  const { contact } = info;
  return (
    <div className="mx-auto max-w-3xl space-y-10 px-4 py-10">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">이용 안내</h1>
        <p className="mt-2 text-sm text-gray-700">
          K-Cosmetics 는 계정 하나로 가입한 뒤, 하려는 일에 맞춰 매장 또는 공급자 화면에서 따로
          신청합니다.
        </p>
      </div>

      <section aria-labelledby="start" className="space-y-4">
        <h2 id="start" className="text-xl font-bold text-gray-900">
          이렇게 시작합니다
        </h2>
        {TRACKS.map((track) => (
          <article
            key={track.id}
            aria-labelledby={`track-${track.id}`}
            className="rounded-2xl border border-gray-200 bg-white p-5"
          >
            <h3 id={`track-${track.id}`} className="font-semibold text-gray-900">
              {track.title}
            </h3>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-gray-700">
              {track.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {track.link && (
              <a
                className="mt-3 inline-flex min-h-11 items-center font-medium text-brand-700 underline"
                href={track.link.href}
              >
                {track.link.label}
              </a>
            )}
          </article>
        ))}
        <div className="flex flex-wrap gap-3">
          <a
            href={ACCOUNT_CENTER.signup}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
          >
            회원가입
          </a>
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-5 font-semibold text-gray-800 hover:border-brand-500"
          >
            로그인
          </Link>
        </div>
      </section>

      <section aria-labelledby="faq" className="space-y-3">
        <h2 id="faq" className="text-xl font-bold text-gray-900">
          자주 묻는 질문
        </h2>
        <div className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {FAQ.map((item) => (
            <details key={item.q} className="group px-5 py-3">
              <summary className="flex min-h-11 cursor-pointer items-center font-medium text-gray-900">
                {item.q}
              </summary>
              <p className="pb-2 text-sm text-gray-700">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="chatgpt-title" id="chatgpt" className="space-y-3">
        <h2 id="chatgpt-title" className="text-xl font-bold text-gray-900">
          ChatGPT 로 쓰기
        </h2>
        <p className="text-sm text-gray-700">
          K-Cosmetics 는 화장품 전용 ChatGPT 연결을 둡니다(o4o-약국 연결과 따로). 계정 하나로
          연결하고, ChatGPT 는 그때그때 내 화장품 역할 안에서만 일합니다.
        </p>
        <ul className="grid gap-3 sm:grid-cols-3">
          {CHATGPT_ABILITIES.map((group) => (
            <li key={group.role} className="rounded-2xl border border-gray-200 bg-white p-4">
              <h3 className="font-semibold text-gray-900">{group.role}</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">
                {group.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
          <li>ChatGPT 설정의 앱 · 커넥터에서 아래 주소로 K-Cosmetics 를 추가합니다.</li>
          <li>K-Cosmetics 로그인 · 동의 화면이 열리면 허용합니다.</li>
          <li>연결은 내 계정에서 언제든 끊을 수 있습니다.</li>
        </ol>
        <p className="break-all rounded-lg bg-gray-100 px-3 py-2 font-mono text-sm text-gray-900">
          {CHATGPT_MCP_URL}
        </p>
        <p className="text-xs text-gray-600">
          ChatGPT 화장품 연결은 준비 중입니다. 열리면 이 안내대로 쓰면 됩니다.
        </p>
      </section>

      <section aria-labelledby="contact" className="space-y-2">
        <h2 id="contact" className="text-xl font-bold text-gray-900">
          문의
        </h2>
        {hasContact(info) ? (
          <ul className="space-y-1 text-sm text-gray-700">
            {contact.email && (
              <li>
                메일:{' '}
                <a className="font-medium underline" href={`mailto:${contact.email}`}>
                  {contact.email}
                </a>
              </li>
            )}
            {contact.phone && (
              <li>
                전화:{' '}
                <a className="font-medium underline" href={telHref(contact.phone)}>
                  {contact.phone}
                </a>
              </li>
            )}
          </ul>
        ) : (
          <p className="text-sm text-gray-700">고객센터 안내는 준비 중입니다.</p>
        )}
      </section>
    </div>
  );
}
