/**
 * O4O Retail 로고 (로그인·가입·동의 화면 공통).
 *
 * 승인된 공식 로고 파일을 받으면 apps/web/public/brand/ 에 두고 LOGO_SRC 에 그 경로를 넣는다.
 * 그 전까지는 글자 로고(O4O Retail)를 쓴다. 로고를 바꿀 곳은 이 파일 하나다.
 */
export const LOGO_SRC: string | null = null;

export function BrandLogo({ caption }: { caption?: string }) {
  return (
    <div className="brand-logo">
      {LOGO_SRC ? (
        <img src={LOGO_SRC} alt="O4O Retail" className="brand-logo-img" />
      ) : (
        <div className="brand brand-lg" role="img" aria-label="O4O Retail">
          O4O <span>Retail</span>
        </div>
      )}
      {caption && <div className="brand-logo-caption">{caption}</div>}
    </div>
  );
}
