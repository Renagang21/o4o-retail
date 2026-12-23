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
        kind: 'youtube',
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
    expect(v.kind).toBe('youtube');
    if (v.kind === 'youtube') expect(v.embedUrl).not.toMatch(/autoplay|mute|loop/);
  });

  it('입력값 검사는 시청 주소로 바꾸고, 잘못되면 안내 문구로 거절한다', () => {
    expect(guideVideoUrl.parse(`https://youtu.be/${ID}?si=x`)).toBe(`https://www.youtube.com/watch?v=${ID}`);
    const r = guideVideoUrl.safeParse('https://www.youtube.com/playlist?list=PL1234567890');
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain('유튜브 개별 영상 주소');
    expect(r.error?.issues[0]?.message).toContain('.mp4');
  });

  it('매장 TV 화면 영상 해석은 그대로다(쇼츠 허용·자동재생·반복)', () => {
    expect(screenVideoEmbed(`https://www.youtube.com/shorts/${ID}`)).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&mute=1&loop=1&playlist=${ID}&controls=0&playsinline=1`,
    );
    expect(screenVideoEmbed(`https://youtu.be/${ID}`)).toContain('autoplay=1');
    expect(screenVideoEmbed('https://vimeo.com/123456')).toContain('player.vimeo.com/video/123456');
    expect(screenVideoEmbed('https://www.youtube.com/playlist?list=PL1')).toBeNull();
  });
  it('외부 HTTPS MP4: 공개 이름 서버의 .mp4 파일 주소만 받고 # 뒤는 버린다(#46 7973020350)', () => {
    expect(guideVideoOf('https://media.example.com/guide/start.mp4')).toEqual({ kind: 'mp4', watchUrl: 'https://media.example.com/guide/start.mp4', src: 'https://media.example.com/guide/start.mp4' });
    expect(guideVideoOf(' https://cdn.example.org/a/%EC%8B%9C%EC%9E%91.MP4?v=2#t=10 ')?.watchUrl).toBe('https://cdn.example.org/a/%EC%8B%9C%EC%9E%91.MP4?v=2');
    expect(guideVideoUrl.parse('https://media.example.com/g.mp4#x')).toBe('https://media.example.com/g.mp4');
    for (const url of [
      'http://media.example.com/g.mp4',
      'https://media.example.com/g.mp4.html',
      'https://media.example.com/g.webm',
      'https://media.example.com/g',
      'https://media.example.com/watch?v=g.mp4',
      'https://user:pw@media.example.com/g.mp4',
      'https://media.example.com:8443/g.mp4',
      'https://localhost/g.mp4',
      'https://127.0.0.1/g.mp4',
      'https://[::1]/g.mp4',
      'https://nas.local/g.mp4',
      'https://files.internal/g.mp4',
      `https://media.example.com/${'a'.repeat(500)}.mp4`,
      // 유튜브 주소 모양은 MP4 로 보지 않는다
      'https://www.youtube.com/shorts/x.mp4',
      'https://youtu.be/x/y.mp4',
      'data:video/mp4;base64,AAAA',
    ]) expect(guideVideoOf(url), url).toBeNull();
  });
});
