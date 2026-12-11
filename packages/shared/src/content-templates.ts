/*
 * 콘텐츠 템플릿(새 콘텐츠를 빈칸 대신 틀에서 시작). 화면이 고르면 제목·요약·본문 칸을 채우고, 사용자가 [ ] 자리를 고쳐 쓴다.
 * 본문은 콘텐츠 정제(허용 태그)를 그대로 통과하는 HTML 만 쓴다(시험으로 확인). 가상의 안내 문구만 담는다.
 */
export type ContentTemplateFor = 'store' | 'supplier' | 'cooperative';

export interface ContentTemplate {
  id: string;
  label: string;
  /** 어떤 사업체에 보일지 */
  for: ContentTemplateFor[];
  title: string;
  summary: string;
  body: string;
}

export const contentTemplates: ContentTemplate[] = [
  {
    id: 'product-intro',
    label: '상품 소개',
    for: ['store', 'supplier', 'cooperative'],
    title: '[상품명] 소개',
    summary: '[한 줄로 상품의 좋은 점]',
    body: [
      '<h2>[상품명]</h2>',
      '<p>[어떤 분께 좋은 상품인지 한두 문장으로 적어 주세요.]</p>',
      '<h3>이런 점이 좋아요</h3>',
      '<ul><li>[특징 1]</li><li>[특징 2]</li><li>[특징 3]</li></ul>',
      '<h3>사용 방법</h3>',
      '<p>[사용 순서·양·횟수]</p>',
      '<h3>알아 두세요</h3>',
      '<p><small>[보관 방법·주의 사항. 포장에 적힌 내용을 그대로 옮겨 주세요.]</small></p>',
    ].join('\n'),
  },
  {
    id: 'event',
    label: '행사·할인 안내',
    for: ['store', 'supplier', 'cooperative'],
    title: '[행사 이름] 안내',
    summary: '[기간] 동안 [혜택]',
    body: [
      '<h2>[행사 이름]</h2>',
      '<p><strong>기간</strong>: [시작일] ~ [끝일]</p>',
      '<p><strong>혜택</strong>: [할인율·증정 내용]</p>',
      '<h3>대상 상품</h3>',
      '<ul><li>[상품 1]</li><li>[상품 2]</li></ul>',
      '<p><small>[재고 소진 시 조기 종료 등 조건을 적어 주세요.]</small></p>',
    ].join('\n'),
  },
  {
    id: 'new-arrival',
    label: '신상품 입고',
    for: ['store', 'supplier'],
    title: '새로 들어온 [상품명]',
    summary: '[입고일]에 새로 들어왔습니다',
    body: [
      '<h2>새로 들어온 [상품명]</h2>',
      '<p>[어떤 상품인지, 왜 들여왔는지 적어 주세요.]</p>',
      '<table><thead><tr><th>항목</th><th>내용</th></tr></thead><tbody>',
      '<tr><td>규격</td><td>[용량·개수]</td></tr>',
      '<tr><td>제조사</td><td>[제조사]</td></tr>',
      '<tr><td>진열 위치</td><td>[매장 안 위치]</td></tr>',
      '</tbody></table>',
    ].join('\n'),
  },
  {
    id: 'season-tip',
    label: '계절 생활 정보',
    for: ['store', 'supplier', 'cooperative'],
    title: '[계절] 생활 정보: [주제]',
    summary: '[주제]를 위해 알아 두면 좋은 점',
    body: [
      '<h2>[주제]</h2>',
      '<p>[왜 이 계절에 필요한 정보인지 적어 주세요.]</p>',
      '<h3>이렇게 해 보세요</h3>',
      '<ol><li>[방법 1]</li><li>[방법 2]</li><li>[방법 3]</li></ol>',
      '<blockquote>[매장에서 함께 보면 좋은 상품을 안내해 주세요.]</blockquote>',
    ].join('\n'),
  },
  {
    id: 'store-notice',
    label: '매장 공지',
    for: ['store'],
    title: '[공지 제목]',
    summary: '[공지 내용 한 줄]',
    body: ['<h2>[공지 제목]</h2>', '<p>[안내할 내용]</p>', '<p><strong>적용일</strong>: [날짜]</p>', '<p>문의: [매장 전화]</p>'].join('\n'),
  },
  {
    id: 'coop-guide',
    label: '회원 매장 안내 자료',
    for: ['cooperative'],
    title: '[자료 제목]',
    summary: '회원 매장이 가져가 쓰는 [주제] 안내',
    body: [
      '<h2>[자료 제목]</h2>',
      '<p>[회원 매장에 전할 내용]</p>',
      '<h3>매장에서 쓰는 방법</h3>',
      '<ul><li>[매장 화면·QR 에 올리기]</li><li>[진열대 옆에 붙이기]</li></ul>',
    ].join('\n'),
  },
];

export const contentTemplatesFor = (kind: ContentTemplateFor) => contentTemplates.filter((t) => t.for.includes(kind));
