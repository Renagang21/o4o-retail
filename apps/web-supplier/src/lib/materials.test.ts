import { describe, expect, it } from 'vitest';
import { htmlToText, isVideoUrl, signageActionsOf, textToHtml } from './materials';

describe('매장용 설명 글 ↔ HTML', () => {
  it('빈 줄은 문단, 줄바꿈은 <br>, 특수 문자는 이스케이프', () => {
    expect(textToHtml(' 첫 문단\n둘째 줄\n\n <b>둘째</b> & "문단" ')).toBe(
      '<p>첫 문단<br>둘째 줄</p><p>&lt;b&gt;둘째&lt;/b&gt; &amp; &quot;문단&quot;</p>',
    );
  });

  it('저장된 HTML 을 편집용 글로 되돌린다', () => {
    expect(htmlToText('<p>첫 문단<br>둘째 줄</p><p>&lt;b&gt; &amp;</p>')).toBe(
      '첫 문단\n둘째 줄\n\n<b> &',
    );
    expect(htmlToText('<ul><li>보습</li><li>진정</li></ul>')).toBe('· 보습\n\n· 진정');
  });

  it('왕복해도 글이 같다', () => {
    const text = '수분 크림입니다.\n하루 두 번.\n\n민감 피부 <테스트> 완료';
    expect(htmlToText(textToHtml(text))).toBe(text);
  });
});

describe('사이니지 영상', () => {
  it('YouTube · Vimeo 주소만 받는다', () => {
    expect(isVideoUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isVideoUrl('https://youtu.be/abc')).toBe(true);
    expect(isVideoUrl('https://vimeo.com/123')).toBe(true);
    expect(isVideoUrl('youtube.com/watch?v=abc')).toBe(false);
    expect(isVideoUrl('https://example.com/video.mp4')).toBe(false);
  });

  it('상태마다 할 수 있는 일은 서버 전이 표와 같다', () => {
    expect(signageActionsOf('draft').map((a) => a.action)).toEqual(['publish']);
    expect(signageActionsOf('active').map((a) => a.action)).toEqual(['archive']);
    expect(signageActionsOf('archived').map((a) => a.action)).toEqual(['unarchive']);
    expect(signageActionsOf('pending')).toEqual([]);
  });
});
