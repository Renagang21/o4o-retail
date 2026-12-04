import { describe, expect, it } from 'vitest';
import { parsePrice, signageEmbedUrl } from './signage';

const video = (sourceUrl: string, sourceType = 'youtube', embedId: string | null = null) => ({
  sourceUrl,
  sourceType,
  embedId,
});

describe('signageEmbedUrl', () => {
  it('YouTube 주소를 자동 재생 임베드로 바꾼다', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=abcDEF12345',
      'https://youtu.be/abcDEF12345',
      'https://youtube.com/shorts/abcDEF12345',
    ]) {
      expect(signageEmbedUrl(video(url))).toBe(
        'https://www.youtube-nocookie.com/embed/abcDEF12345?autoplay=1&mute=1&loop=1&playlist=abcDEF12345&playsinline=1&rel=0',
      );
    }
  });

  it('Vimeo 주소를 바꾼다', () => {
    expect(signageEmbedUrl(video('https://vimeo.com/123456', 'vimeo'))).toBe(
      'https://player.vimeo.com/video/123456?autoplay=1&muted=1&loop=1&autopause=0',
    );
  });

  it('서버가 준 embedId 를 먼저 쓴다', () => {
    expect(signageEmbedUrl(video('https://vimeo.com/channels/x', 'vimeo', '987'))).toContain(
      '/video/987?',
    );
  });

  it('모르는 주소 · 이상한 ID 는 null', () => {
    expect(signageEmbedUrl(video('https://example.com/a.mp4', 'url'))).toBeNull();
    expect(signageEmbedUrl(video('not a url'))).toBeNull();
    expect(signageEmbedUrl(video('https://youtu.be/x', 'youtube', '"><script>'))).toBeNull();
  });
});

describe('parsePrice', () => {
  it('쉼표 · 원을 허용한다', () => {
    expect(parsePrice('12,000원')).toBe(12000);
    expect(parsePrice(' 9900 ')).toBe(9900);
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('1.5')).toBeNull();
  });
});
