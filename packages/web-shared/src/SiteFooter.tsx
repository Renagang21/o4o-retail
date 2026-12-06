import { ACCOUNT_CENTER, siteUrl } from './site';
import { SITE_INFO, hasBusiness, telHref, type SiteInfo } from './siteInfo';

const link = 'underline-offset-2 hover:underline';

/**
 * 공통 바닥글 — 약관 · 개인정보 · 이용 안내 · 문의 · 사업자 정보.
 * 문의 · 사업자 값은 배포 설정에서 온다(없으면 그 줄을 숨긴다).
 */
export function SiteFooter({ info = SITE_INFO }: { info?: SiteInfo }) {
  const { contact, business } = info;
  const businessLines = [
    business.name && `상호 ${business.name}`,
    business.owner && `대표 ${business.owner}`,
    business.registrationNo && `사업자등록번호 ${business.registrationNo}`,
    business.mailOrderNo && `통신판매업 신고 ${business.mailOrderNo}`,
    business.address && `주소 ${business.address}`,
  ].filter((line): line is string => Boolean(line));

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
            <span>문의</span>
            {contact.email && (
              <a className={link} href={`mailto:${contact.email}`}>
                {contact.email}
              </a>
            )}
            {contact.phone && (
              <a className={link} href={telHref(contact.phone)}>
                {contact.phone}
              </a>
            )}
            {contact.hours && <span>{contact.hours}</span>}
          </p>
        )}
        {hasBusiness(info) && (
          <p className="flex flex-wrap gap-x-3 gap-y-1" aria-label="사업자 정보">
            {businessLines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </p>
        )}
      </div>
    </footer>
  );
}
