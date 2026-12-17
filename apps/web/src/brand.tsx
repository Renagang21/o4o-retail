import { apexHref, serviceKey, serviceName, splitSpaces } from './site';
/**
 * O4O Retail 공식 로고 (WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1).
 *
 * 원본은 apps/web/brand-source/o4o-retail-logo.png(대표자 제공), 화면용 파일은
 * scripts/brand/generate.py 가 apps/web/public/brand/<판>/ 에 만든다. 로고를 바꿀 곳은 이 파일과 그 스크립트뿐이다.
 * 판 번호를 올리면 주소가 바뀌어 브라우저에 남은 옛 그림을 쓰지 않는다(index.html 의 아이콘 주소도 같이 올린다).
 */
export const BRAND_VERSION = 'v1';
/** 서비스별 로고 폴더(retailtok 은 brand/retailtok/<판>/, 서버의 index.html 아이콘 주소와 같은 곳) */
const at = (file: string) => (serviceKey() === 'retailtok' ? `/brand/retailtok/${BRAND_VERSION}/${file}` : `/brand/${BRAND_VERSION}/${file}`);
export const logoSrc = () => at('logo-192.png');
const logoSrcSet = () => `${at('logo-96.png')} 1x, ${at('logo-192.png')} 2x, ${at('logo-384.png')} 4x`;

/** 한 주소 체계에서는 로그인 뒤 / 가 업무 화면이므로 공개 홈 /about 으로 돌아간다. */
export function MainHomeLink() {
  return (
    <a className="btn btn-sm main-home-link" href={apexHref(splitSpaces() ? '/' : '/about')} title={`${serviceName()} 메인으로 이동`}>
      메인
    </a>
  );
}

/** 로그인·가입·동의·운영 관리 첫 화면의 큰 로고 */
export function BrandLogo({ caption }: { caption?: string }) {
  return (
    <div className="brand-logo">
      <img src={logoSrc()} srcSet={`${at('logo-192.png')} 1x, ${at('logo-384.png')} 2x`} alt={serviceName()} className="brand-logo-img" width={96} height={96} />
      {caption && <div className="brand-logo-caption">{caption}</div>}
      <MainHomeLink />
    </div>
  );
}

/** 상단 바·대표 홈 머리글의 로고(그림 + 글자). 글자는 화면 읽기 프로그램에 한 번만 읽히도록 그림은 장식으로 둔다 */
export function BrandMark() {
  if (serviceKey() === 'retailtok') {
    // retailtok 확정 가로형 로고(심벌+글자). 좁은 화면 상단 바는 정사각형 아이콘만
    return (
      <>
        <img src={at('wordmark-h40.png')} srcSet={`${at('wordmark-h80.png')} 2x, ${at('wordmark-h160.png')} 4x`} alt="" className="brand-wordmark" height={32} />
        <img src={at('logo-96.png')} srcSet={logoSrcSet()} alt="" className="brand-mark brand-mark-compact" width={36} height={36} />
        <span className="brand-word brand-word-rt">retailtok</span>
      </>
    );
  }
  return (
    <>
      <img src={at('logo-96.png')} srcSet={logoSrcSet()} alt="" className="brand-mark" width={36} height={36} />
      <span className="brand-word">{serviceKey() === 'retailtok' ? 'retailtok' : <>O4O <span>Retail</span></>}</span>
    </>
  );
}
