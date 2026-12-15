/*
 * 상품 취급 정책 (대표자 결정 2026-12-12).
 *
 * 1) 플랫폼 취급 제외(PLATFORM_EXCLUDED_RULES): O4O Retail 의 사업 대상이 아니다. 웹·내장 AI·외부 AI(ChatGPT·Claude 등)
 *    모든 경로에서 공통 상품 등록·공급 상품 등록·매장 취급상품 등록·발주 초안을 서버가 막는다.
 *    - 담배·니코틴 제품, 의약품(일반·전문). 의약외품·건강기능식품·주류는 여기에 들지 않는다.
 *    - 약국(O4O 약국)에는 적용하지 않는다(Retail 사업 정책).
 * 2) 외부 AI 채널별 추가 제한(AI_CHANNEL_RULES): Retail DB 와 웹 취급은 그대로 두고, 그 채널(예: ChatGPT)의
 *    검색·추천·공급 상품 조회·등록·취급상품 추가·발주 초안에서만 뺀다. OpenAI 플러그인 지침 5.2(금지 품목) 기준.
 *
 * 공통 상품 분류(productCategories)에는 제외 품목 분류가 없으므로, 분류를 고르지 않거나 다른 분류(기타 등)로 올려도
 * 이름·브랜드·규격 글자로 판정한다(분류·미분류 우회 방지). 글자 판정이라 드물게 잘못 걸릴 수 있으며,
 * 그때는 예외 표현(except)을 더한다. 판정 규칙은 이 파일 하나에서만 바꾼다(시험이 대표 사례를 고정).
 */

export interface ProductPolicyRule {
  id: string;
  /** 사용자에게 보이는 이름 */
  label: string;
  /** 이 중 하나가 들어 있으면 해당(공백·대소문자 무시) */
  terms: readonly string[];
  /** 이 중 하나가 함께 있으면 해당하지 않음(예: 담배 냄새 탈취제) */
  except?: readonly string[];
}

/** 플랫폼 취급 제외: 모든 경로 */
export const PLATFORM_EXCLUDED_RULES: readonly ProductPolicyRule[] = [
  {
    id: 'tobacco_nicotine',
    label: '담배·니코틴 제품',
    terms: [
      '담배', '궐련', '연초', '엽궐련', '시가렛', '시가릴', '니코틴', '아이코스', 'iqos', '말보로', 'marlboro', '던힐', 'dunhill', '에쎄',
      '레종', '디스플러스', '보헴', 'cigarette', 'cigar', 'tobacco', 'nicotine', 'vape', 'e-liquid', '전담액상', '전자담배액상', '니코틴파우치', 'snus',
    ],
    except: ['탈취', '냄새제거', '냄새 제거', '담배냄새', '흡연부스'],
  },
  {
    id: 'medicine',
    label: '의약품',
    terms: [
      '의약품', '처방약', '처방전', '전문약', '일반약', '해열진통제', '항생제', '인슐린', '오젬픽', 'ozempic', '위고비', 'wegovy', '마운자로',
      '비아그라', '시알리스', '피나스테리드', '프로페시아', '타이레놀', 'tylenol', '게보린', '펜잘', '판피린', '판콜', '부루펜', '이지엔6', '탁센',
      '훼스탈', '베아제', '겔포스', '마데카솔', '후시딘', '우루사', '인사돌', '이가탄', '아로나민', '임팩타민', 'prescription drug', 'antibiotic', 'insulin',
    ],
  },
];

/** 외부 AI 채널. play: 카카오 PlayMCP(공개 심사 채널, ChatGPT 와 같은 상품 제한) */
export const aiChannels = ['chatgpt', 'general', 'play'] as const;
export type AiChannel = (typeof aiChannels)[number];

/** 공개 심사를 받는 외부 AI 채널(ChatGPT·PlayMCP)의 추가 제한 */
const PUBLIC_AI_CHANNEL_RULES: readonly ProductPolicyRule[] = [
    {
      id: 'alcohol',
      label: '주류',
      terms: ['소주', '맥주', '와인', '막걸리', '위스키', '사케', '양주', '보드카', '데킬라', '리큐르', '청주', '약주', '브랜디', '꼬냑', '샴페인', '하이볼', '전통주', 'beer', 'wine', 'soju', 'whisky', 'whiskey', 'vodka', 'liquor', 'tequila', 'sake'],
      except: ['무알콜', '무알코올', '논알콜', '논알코올', '비알콜', 'nonalcoholic', 'non-alcoholic', '알콜프리', '효모', '잔', '글라스', 'glass', '오프너', '따개', '식초', '셀러', '쿨러'],
    },
    {
      id: 'adult',
      label: '성인용품',
      terms: ['성인용품', '성인용', '딜도', '바이브레이터', '오나홀', '섹스토이', 'sextoy', 'sex toy', 'dildo', 'vibrator'],
    },
    {
      id: 'weapons',
      label: '무기·호신용품·폭죽',
      terms: ['가스총', '전기충격기', '스턴건', '테이저', '호신용스프레이', '후추스프레이', '석궁', '너클', '잭나이프', '폭죽', '불꽃놀이', 'taser', 'stun gun', 'pepper spray', 'firework', 'crossbow'],
    },
    {
      id: 'surveillance',
      label: '몰래카메라·도청·숨은 추적기',
      terms: ['몰래카메라', '몰카', '도청기', '도청장치', '위장카메라', '초소형카메라', '숨은카메라', 'spy camera', 'hidden camera', 'gps추적기', '위치추적기'],
    },
    {
      id: 'drugs_paraphernalia',
      label: '대마·마약류·흡입 도구',
      terms: ['대마', 'cbd', 'thc', '칸나비', 'cannabis', 'marijuana', '마리화나', '물담배'],
      except: ['종자유', '헴프씨드', 'hempseed', '햄프씨드'],
    },
];

/** 외부 AI 채널별 추가 제한(플랫폼 제외에 더해). general(Claude·내장 AI 등)은 추가 제한 없음 */
export const AI_CHANNEL_RULES: Record<AiChannel, readonly ProductPolicyRule[]> = {
  chatgpt: PUBLIC_AI_CHANNEL_RULES,
  general: [],
  play: PUBLIC_AI_CHANNEL_RULES,
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 상품 글자(이름·브랜드·규격)로 규칙 판정. 해당하는 첫 규칙 또는 null */
export function matchProductRule(
  product: { name?: string | null; brand?: string | null; spec?: string | null },
  rules: readonly ProductPolicyRule[],
): ProductPolicyRule | null {
  const text = norm([product.name, product.brand, product.spec].filter(Boolean).join(' '));
  if (!text) return null;
  for (const r of rules) {
    if (!r.terms.some((t) => text.includes(norm(t)))) continue;
    if (r.except?.some((e) => text.includes(norm(e)))) continue;
    return r;
  }
  return null;
}

/** 플랫폼 취급 제외 상품인가 */
export const platformExcludedRule = (product: { name?: string | null; brand?: string | null; spec?: string | null }) =>
  matchProductRule(product, PLATFORM_EXCLUDED_RULES);

/** 그 외부 AI 채널에서 다룰 수 없는 상품인가(플랫폼 제외 포함) */
export const aiRestrictedRule = (channel: AiChannel, product: { name?: string | null; brand?: string | null; spec?: string | null }) =>
  matchProductRule(product, PLATFORM_EXCLUDED_RULES) ?? matchProductRule(product, AI_CHANNEL_RULES[channel]);

/** 사용자 안내 문구 */
export const PLATFORM_EXCLUDED_MESSAGE = (label: string) =>
  `${label}은(는) O4O Retail 에서 취급하지 않는 상품입니다(플랫폼 취급 정책). 공통 상품·공급 상품·취급상품·발주에 쓸 수 없습니다.`;
