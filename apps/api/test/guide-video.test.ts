import { describe, expect, it } from 'vitest';
import { guideVideoOf, guideVideoUrl, screenVideoEmbed } from '@o4o-retail/shared';

/*
 * 이용 가이드 영상 주소(o4o-management #46): 유튜브 개별 시청 주소만, 자동재생 없는 재생 칸.
 * DB 없이 확인하는 계약 시험이다(저장 연동은 #46 결정 뒤). 매장 TV 화면 영상 해석은 그대로인지 함께 본다.
 * 영상 ID 는 가상 값이다.
 */
const ID = 'AbCdEfGh_1-';

describe('가이드 영상 주소', () => {
  it('watch·youtu.be 를 받고 시청 주소를 ID 로 다시 만든다', () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}`,
      `https://m.youtube.com/watch?v=${ID}&t=30s`,
      `https://www.youtube.com/watch?v=${ID}&list=PL1234567890&index=2`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=share123`,
      `  https://youtu.be/${ID}/  `,
    ]) {
      expect(guideVideoOf(url), url).toEqual({
        id: ID,
        watchUrl: `https://www.youtube.com/watch?v=${ID}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1`,
      });
    }
  });

  it('잘못된 주소·채널·재생목록 전용·쇼츠·다른 사이트는 받지 않는다', () => {
    for (const url of [
      '',
      '유튜브 주소',
      `http://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/watch`,
      `https://www.youtube.com/watch?v=short`,
      `https://www.youtube.com/watch?v=${ID}xyz`,
      'https://www.youtube.com/@o4o-sample',
      'https://www.youtube.com/channel/UC1234567890abcdefghij',
      'https://www.youtube.com/c/sample',
      'https://www.youtube.com/playlist?list=PL1234567890',
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}`,
      `https://youtu.be/`,
      `https://youtu.be/${ID}/extra`,
      `https://evil.example/watch?v=${ID}`,
      `https://youtube.com.evil.example/watch?v=${ID}`,
      `https://user:pw@www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com:8443/watch?v=${ID}`,
      'https://vimeo.com/123456',
      `javascript:alert(1)//youtu.be/${ID}`,
    ]) {
      expect(guideVideoOf(url), url).toBeNull();
    }
  });

  it('재생 칸 주소에 자동재생·소리 끔·반복이 없다', () => {
    const v = guideVideoOf(`https://youtu.be/${ID}`)!;
    expect(v.embedUrl).not.toMatch(/autoplay|mute|loop/);
  });

  it('입력값 검사는 시청 주소로 바꾸고, 잘못되면 안내 문구로 거절한다', () => {
    expect(guideVideoUrl.parse(`https://youtu.be/${ID}?si=x`)).toBe(`https://www.youtube.com/watch?v=${ID}`);
    const r = guideVideoUrl.safeParse('https://www.youtube.com/playlist?list=PL1234567890');
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain('유튜브 개별 영상 주소');
  });

  it('매장 TV 화면 영상 해석은 그대로다(쇼츠 허용·자동재생·반복)', () => {
    expect(screenVideoEmbed(`https://www.youtube.com/shorts/${ID}`)).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&mute=1&loop=1&playlist=${ID}&controls=0&playsinline=1`,
    );
    expect(screenVideoEmbed(`https://youtu.be/${ID}`)).toContain('autoplay=1');
    expect(screenVideoEmbed('https://vimeo.com/123456')).toContain('player.vimeo.com/video/123456');
    expect(screenVideoEmbed('https://www.youtube.com/playlist?list=PL1')).toBeNull();
  });
});
