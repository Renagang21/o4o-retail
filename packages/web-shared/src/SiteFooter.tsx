import { ACCOUNT_CENTER, siteUrl } from './site';
import { telHref, useSiteInfo, type SiteInfo } from './siteInfo';

const link = 'underline-offset-2 hover:underline';

function FooterBody({ info }: { info: SiteInfo }) {
  const { contact } = info;
  return (
    <footer className="border-t border-gray-200 bg-white print:hidden">
      <div className="mx-auto max-w-5xl space-y-2 px-4 py-6 text-xs text-gray-600">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>K-Cosmetics · 화장품 매장과 공급자를 잇는 서비스</span>
          <a className={link} href={`${siteUrl()}/guide`}>
            이용 안내
          </a>
          <a className={link} href={ACCOUNT_CENTER.terms}>
            이용약관
          </a>
          <a className={`${link} font-semibold`} href={ACCOUNT_CENTER.privacy}>
            개인정보 처리방침
          </a>
        </div>
        {(contact.email || contact.phone) && (
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            <span>고객센터</span>
            {contact.phone && (
              <a className={link} href={telHref(contact.phone)}>
                {contact.phone}
              </a>
            )}
            {contact.email && (
              <a className={link} href={`mailto:${contact.email}`}>
                {contact.email}
              </a>
            )}
          </p>
        )}
        {info.businessLines.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-1" aria-label="사업자 정보">
            {info.businessLines.map((line) => (
              <span key={line}>{line}</span>
            ))}
            {info.verificationUrl && (
              <a className={link} href={info.verificationUrl} target="_blank" rel="noreferrer">
                사업자 정보 확인
              </a>
            )}
          </p>
        )}
        {info.notice && <p>{info.notice}</p>}
      </div>
    </footer>
  );
}

function LiveFooter() {
  return <FooterBody info={useSiteInfo()} />;
}

/**
 * 공통 바닥글 — 이용 안내 · 약관 · 개인정보 · 고객센터 · 사업자 정보.
 * 값은 운영자 화면 「사이트 정보」에서 입력한 것(없으면 그 줄을 숨긴다). `info` 를 주면 그것을 쓴다(테스트).
 */
export function SiteFooter({ info }: { info?: SiteInfo }) {
  return info ? <FooterBody info={info} /> : <LiveFooter />;
}
