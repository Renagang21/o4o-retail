import { guideVideoOf } from '@o4o-retail/shared';

/*
 * 이용 가이드 영상 목록(o4o-management #46, O4O Retail·retailtok 공통 부품).
 * 받은 항목 중 유튜브 개별 시청 주소와 외부 HTTPS MP4 주소만 보여 주고(잘못된 주소는 빼고), 자동재생·소리 끔·반복은 없다.
 * 유튜브는 youtube-nocookie 재생 칸, MP4 는 브라우저 기본 재생기(controls·playsInline, 처음엔 정보만 읽음).
 * 어느 서비스의 영상인지는 부르는 쪽이 그 서비스 자료만 넘긴다(두 서비스는 DB 가 따로라 섞이지 않는다).
 * 매장 콘텐츠 영상·TV·태블릿 화면과는 따로다.
 */
export interface GuideVideoItem {
  id: string;
  title: string;
  summary?: string;
  url: string;
}

export function GuideVideoList({ items }: { items: GuideVideoItem[] }) {
  const shown = items.flatMap((it) => {
    const v = guideVideoOf(it.url);
    return v ? [{ ...it, v }] : [];
  });
  if (!shown.length)
    return (
      <div className="note note-info" role="status">
        아직 등록된 영상 가이드가 없습니다.
      </div>
    );
  return (
    <ul className="guide-videos" aria-label="영상 가이드 목록">
      {shown.map((x) => (
        <li key={x.id} className="card guide-video">
          <h3>{x.title}</h3>
          {x.summary && <p className="muted small">{x.summary}</p>}
          {x.v.kind === 'youtube' ? (
            <>
              <div className="guide-video-frame">
                <iframe
                  src={x.v.embedUrl}
                  title={`${x.title} (YouTube 영상)`}
                  loading="lazy"
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
              <a href={x.v.watchUrl} target="_blank" rel="noopener noreferrer">
                YouTube에서 보기
              </a>
            </>
          ) : (
            <>
              <div className="guide-video-frame">
                <video src={x.v.src} controls playsInline preload="metadata" aria-label={`${x.title} (영상)`}>
                  <a href={x.v.src}>영상 파일 열기</a>
                </video>
              </div>
              <a href={x.v.src} target="_blank" rel="noopener noreferrer">
                영상 파일로 보기
              </a>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
