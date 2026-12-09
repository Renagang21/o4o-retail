import type { SiteDoc } from '../db/schema/content.js';

/*
 * 홈페이지 기본 틀(표준 작업). 매장 정보는 자리표시로만 들어 있어 어느 매장이 써도 그 매장 자료로 채워진다.
 * 사용자는 틀을 불러와 고치거나, 외부 AI 에게 틀과 작성 규칙을 주고 새 디자인을 받아 붙여 넣는다.
 */
export interface SiteTemplate {
  id: string;
  name: string;
  description: string;
  doc: SiteDoc;
}

const visitPage = { path: 'visit', title: '오시는 길', description: '', inNav: true, html: '<h1>오시는 길</h1>{{block:visit}}<p>방문 전에 전화로 영업 여부를 확인해 주세요. <a href="tel:{{store.phone}}">{{store.phone}}</a></p>' };

export const SITE_TEMPLATES: SiteTemplate[] = [
  {
    id: 'basic',
    name: '기본',
    description: '소개·소식·상품·오시는 길을 한 페이지에 담은 간단한 틀',
    doc: {
      css: `body{font-size:16px}
.hero{padding:32px 0 16px;border-bottom:1px solid #e4e7eb;margin-bottom:24px}
.hero h1{font-size:2rem;margin:0 0 .3em}
.hero p{color:#52606d;margin:0}
section{margin:0 0 28px}
h2{font-size:1.25rem;border-left:4px solid #0b69a3;padding-left:8px}`,
      pages: [
        {
          path: '',
          title: '홈',
          description: '',
          inNav: true,
          html: `<div class="hero"><h1>{{site.title}}</h1><p>{{site.intro}}</p></div>
<section><h2>매장 소식</h2>{{block:news}}</section>
<section><h2>판매 상품</h2>{{block:products}}</section>
<section><h2>오시는 길</h2>{{block:visit}}</section>`,
        },
      ],
    },
  },
  {
    id: 'neighborhood',
    name: '동네 가게',
    description: '따뜻한 색의 소개 중심 틀(홈·상품·오시는 길 3쪽)',
    doc: {
      css: `body{background:#fffaf3;color:#3d2c1e;max-width:880px}
h1,h2{color:#9a3412}
.welcome{background:#fff;border:1px solid #fde2c4;border-radius:16px;padding:28px;text-align:center}
.welcome h1{font-size:2.1rem;margin:0 0 .4em}
.points{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:20px 0}
.points article{background:#fff;border-radius:12px;padding:16px;border:1px solid #fde2c4}
.o4o-product{background:#fff;border-color:#fde2c4}`,
      pages: [
        {
          path: '',
          title: '홈',
          description: '',
          inNav: true,
          html: `<div class="welcome"><h1>{{store.name}}</h1><p>{{site.intro}}</p><p><a href="{{link:visit}}">오시는 길 보기</a></p></div>
<div class="points">
<article><h2>우리 가게는</h2><p>가게 자랑을 적어 주세요.</p></article>
<article><h2>영업시간</h2><p>{{store.hours}}</p></article>
<article><h2>문의</h2><p><a href="tel:{{store.phone}}">{{store.phone}}</a></p></article>
</div>
<h2>새 소식</h2>{{block:news}}`,
        },
        { path: 'products', title: '상품', description: '', inNav: true, html: '<h1>판매 상품</h1><p>가격은 매장 사정에 따라 달라질 수 있습니다.</p>{{block:products}}' },
        visitPage,
      ],
    },
  },
  {
    id: 'catalog',
    name: '상품 안내',
    description: '상품 목록을 앞에 두는 틀(홈·소식·오시는 길 3쪽)',
    doc: {
      css: `body{max-width:1100px}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:end;gap:8px;border-bottom:2px solid #1f2933;padding:16px 0;margin-bottom:16px}
.top h1{margin:0;font-size:1.8rem}
.top p{margin:0;color:#52606d}
.o4o-products ul{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.o4o-price{color:#c2410c;font-size:1.1rem}`,
      pages: [
        { path: '', title: '홈', description: '', inNav: true, html: '<div class="top"><h1>{{site.title}}</h1><p>{{store.hours}}</p></div><p>{{site.intro}}</p>{{block:products}}' },
        { path: 'news', title: '소식', description: '', inNav: true, html: '<h1>매장 소식</h1>{{block:news}}' },
        visitPage,
      ],
    },
  },
];
