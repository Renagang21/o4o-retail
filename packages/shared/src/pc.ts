import { z } from 'zod';

/*
 * 매장 PC 연결·업무자동화 (약국 O4O local-agent · remote_pc_jobs 계승, 최신 정책 반영).
 * - 매장 PC 의 연결 프로그램(pc-agent)은 사람 로그인과 별개의 PC 자격증명으로 접속한다(일회용 연결 코드로 발급).
 * - 서버는 정해진 업무 종류만 요청할 수 있다. 폴더는 PC 쪽에서 사용자가 등록한 별칭으로만 가리킨다
 *   (서버·AI 가 임의 경로·명령을 보내지 못한다). 프로그램을 실행하는 업무는 없다.
 * - 위험한 업무(웹 열기·창 앞으로·창 입력)는 사람이 화면에서 확인해야 실행된다. 외부·내장 AI 는 확인할 수 없다.
 * - 실행 중 연결이 끊긴 위험 업무는 자동으로 다시 실행하지 않고 '확인 필요(needs_review)'로 둔다.
 * - 범용 업무 자동화: POS·ERP·엑셀·발주 프로그램을 구분하지 않는다(대표자 결정 2026-12-14, WO-O4O-RETAIL-PC-ACTIVE-APPLICATION-AUTOMATION-V1).
 *   사용자가 실행해 둔 프로그램(작업표시줄에 보이는 창, 최소화 포함)에서 이름으로 찾는다. 프로그램을 미리 등록하지 않고 AI 가 실행하지 않는다.
 *   없으면 실행 중인 프로그램 목록을 보여 주고, 같은 프로그램 창이 여럿이면 사용자가 창(window)을 고른다.
 * - 창 조작 경계: 창 하나 안에서 요청 1건 = 왼쪽 클릭 1회 · 한 줄 입력 · ENTER/TAB/ESC 1회.
 *   대화상자·로그인 창이면 멈추고 사람에게 넘긴다. 비밀번호·인증번호는 입력하지 않는다.
 * - 여러 업무를 순서대로 묶은 '절차'는 실행할 때 사람이 한 번 확인하면(위험 단계가 있을 때) 단계별로 이어서 실행되고,
 *   한 단계라도 실패·취소·확인 필요가 되면 거기서 멈춘다. 자동으로 다시 하지 않는다.
 *   멈춘 실행은 사용자가 화면에서 그 단계를 다시 하거나, 사람이 처리한 뒤 다음 단계부터 이어 할 수 있다(하루 안).
 * - 실행은 매번 사용자의 지시로만 시작한다. 정기·예약·무인 실행은 없다(대표자 확정 2026-12-20, o4o-management #39).
 *   절차를 저장했다고 실행을 승인한 것이 아니다.
 * - 절차 입력의 날짜 자리 표시({어제} 등)는 실행을 시작할 때 그날 날짜(한국 시간)로 바뀐다.
 */

export const pcJobStatuses = ['waiting_for_user', 'queued', 'running', 'completed', 'failed', 'cancelled', 'needs_review'] as const;
export type PcJobStatus = (typeof pcJobStatuses)[number];
export const pcJobStatusLabel: Record<PcJobStatus, string> = {
  waiting_for_user: '확인 대기',
  queued: '대기',
  running: '실행 중',
  completed: '완료',
  failed: '실패',
  cancelled: '취소',
  needs_review: '확인 필요',
};

/** PC 쪽 별칭: 영문·숫자·한글·-_ 만. 경로 문자를 받지 않는다 */
const alias = z.string().trim().regex(/^[\p{L}\p{N}_-]{1,40}$/u, '별칭은 글자·숫자·-·_ 만 씁니다');
/** 폴더 안의 파일 이름. 하위 경로·상위 경로를 받지 않는다 */
const fileName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/[\\/:*?"<>|]/.test(v) && v !== '.' && v !== '..', '파일 이름만 적습니다 (경로 없이)');

/** 입력할 문자열: 한 줄, 제어문자 없음 */
const typedText = z
  .string()
  .min(1)
  .max(500)
  .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), '한 줄 글자만 입력합니다 (줄바꿈·제어문자 없음)');
/** 화면 요소 인식(UI Automation)이 다루는 조작 요소 종류. 표·목록 내용은 읽지 않는다 */
export const pcElementTypes = ['Button', 'MenuItem', 'TabItem', 'Hyperlink', 'CheckBox', 'RadioButton', 'Edit', 'ComboBox'] as const;
/** 실행 중인 프로그램 이름(실행 파일 이름이나 프로그램 설명, 일부만 맞아도 됨). 등록한 별칭이 아니다 */
const programName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), '한 줄 이름만 씁니다');
/** 같은 프로그램 창이 여럿일 때 고른 창(window.check 결과의 window 값) */
const windowId = z.string().regex(/^[0-9]{1,19}$/, 'window.check 결과의 window 값을 그대로 씁니다');
const windowTarget = { program: programName, window: windowId.optional(), waitSeconds: z.number().int().min(0).max(30).default(0) };

/** 매장 PC 엑셀·CSV 읽기 한 번에 읽는 최대 줄 수 */
export const PC_EXCEL_ROWS_MAX = 2000;

export const pcTaskInputs = {
  'system.info': z.object({}).strict(),
  'files.list': z.object({ folder: alias, extension: z.enum(['xlsx', 'xls', 'csv', 'txt', 'pdf', 'jpg', 'png']).optional() }).strict(),
  'excel.read': z
    .object({ folder: alias, file: fileName, sheet: z.union([z.string().trim().min(1).max(60), z.number().int().min(1).max(50)]).optional(), maxRows: z.number().int().min(1).max(PC_EXCEL_ROWS_MAX).default(500) })
    .strict(),
  'web.open': z.object({ url: z.url({ protocol: /^https$/ }).max(2000) }).strict(),
  'window.check': z.object({ ...windowTarget, program: programName.optional() }).strict(),
  'window.focus': z.object(windowTarget).strict(),
  'window.input': z.discriminatedUnion('action', [
    z.object({ program: programName, window: windowId.optional(), action: z.literal('click'), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict(),
    z.object({ program: programName, window: windowId.optional(), action: z.literal('type'), text: typedText }).strict(),
    z.object({ program: programName, window: windowId.optional(), action: z.literal('key'), key: z.enum(['ENTER', 'TAB', 'ESC']) }).strict(),
  ]),
  'window.elements': z.object({ ...windowTarget, type: z.enum(pcElementTypes).optional() }).strict(),
  'window.invoke': z
    .object({
      program: programName,
      window: windowId.optional(),
      name: z.string().trim().min(1).max(60).optional(),
      automationId: z.string().trim().min(1).max(80).optional(),
      type: z.enum(pcElementTypes).optional(),
      action: z.enum(['invoke', 'set']),
      text: typedText.optional(),
    })
    .strict()
    .refine((v) => v.name || v.automationId, '요소 이름(name) 또는 자동화 ID(automationId) 가 필요합니다.')
    .refine((v) => v.action !== 'set' || !!v.text, '입력칸에 넣을 글자(text) 가 필요합니다.'),
} as const;
export type PcTaskKind = keyof typeof pcTaskInputs;
export const pcTaskKinds = Object.keys(pcTaskInputs) as PcTaskKind[];

export const pcTasks: Record<PcTaskKind, { label: string; risk: 'read' | 'confirm'; guide: string }> = {
  'system.info': { label: 'PC 상태 확인', risk: 'read', guide: '연결 프로그램 버전·운영체제·등록한 폴더 별칭을 확인합니다.' },
  'files.list': { label: '폴더 파일 목록', risk: 'read', guide: 'PC 에 등록한 폴더(별칭)의 파일 이름·크기·수정일을 봅니다. 하위 폴더는 보지 않습니다.' },
  'excel.read': { label: '엑셀·CSV 읽기', risk: 'read', guide: '등록한 폴더의 엑셀/CSV 파일을 표로 읽어 옵니다. POS·거래처 프로그램이 내보낸 파일을 상품 정리·매입 분석에 씁니다.' },
  'web.open': { label: '웹 페이지 열기', risk: 'confirm', guide: 'PC 의 기본 브라우저로 https 주소를 엽니다. 사람이 화면에서 확인해야 실행됩니다.' },
  'window.check': {
    label: '실행 중인 프로그램 확인',
    risk: 'read',
    guide:
      '사용자가 실행해 둔 프로그램(작업표시줄에 보이는 창, 최소화 포함)을 봅니다(Windows). program 없이 부르면 실행 중인 프로그램 목록, program(실행 파일 이름·프로그램 이름, 일부만 맞아도 됨)을 주면 맞는 프로그램과 창 목록을 줍니다. 없으면 실행 중인 목록을 함께 줍니다. 창 제목은 같은 프로그램 창이 여럿일 때만 고르기용으로 짧게 보이고, 화면 내용은 가져오지 않습니다. waitSeconds 동안 창이 뜨기를 기다릴 수 있습니다.',
  },
  'window.focus': {
    label: '프로그램 창 앞으로',
    risk: 'confirm',
    guide: '실행 중인 프로그램의 창을 앞으로 가져옵니다(최소화돼 있으면 되살림, Windows). 창이 여럿이면 window 로 고른 창만 합니다. 사람이 화면에서 확인해야 실행됩니다.',
  },
  'window.input': {
    label: '프로그램 창 입력',
    risk: 'confirm',
    guide: '앞에 있는 프로그램 창 안에서 왼쪽 클릭 1회(창 안 위치 0~1) · 한 줄 입력 · ENTER/TAB/ESC 중 하나를 합니다(Windows). 대화상자·로그인 창이면 멈춥니다. 비밀번호·인증번호는 입력하지 마세요. 사람이 화면에서 확인해야 실행됩니다.',
  },
  'window.elements': {
    label: '창 요소 보기',
    risk: 'read',
    guide: '실행 중인 프로그램 창 안의 버튼·메뉴·탭·입력칸 같은 조작 요소의 종류·이름·자동화 ID 를 봅니다(Windows, 최대 150개). 표·목록 내용과 입력칸 값, 비밀번호 칸 이름은 가져오지 않습니다. ‘요소 누르기’에 쓸 이름을 확인할 때 씁니다.',
  },
  'window.invoke': {
    label: '창 요소 누르기·입력',
    risk: 'confirm',
    guide: '앞에 있는 프로그램 창에서 이름 또는 자동화 ID 로 요소 하나를 찾아 누르거나(invoke) 입력칸에 한 줄을 넣습니다(set)(Windows). 정확히 하나일 때만 하고, 비밀번호 칸·로그인 창·대화상자면 멈춥니다. 위치 클릭보다 화면 크기·배치가 바뀌어도 안정적입니다. 사람이 화면에서 확인해야 실행됩니다.',
  },
};

export const createPcJobInput = z.object({
  requestId: z.uuid(),
  /** 생략하면 내 지정 PC */
  deviceId: z.uuid().optional(),
  kind: z.enum(pcTaskKinds as [PcTaskKind, ...PcTaskKind[]]),
  input: z.record(z.string(), z.unknown()).default({}),
  /** 사람이 알아보도록 남기는 한 줄 */
  note: z.string().trim().max(200).default(''),
  /** 저장한 절차에서 실행한 경우 */
  procedureId: z.uuid().optional(),
});
export type CreatePcJobInput = z.infer<typeof createPcJobInput>;

export const PC_PROCEDURE_STEPS_MAX = 10;
export const pcProcedureStep = z.object({
  kind: z.enum(pcTaskKinds as [PcTaskKind, ...PcTaskKind[]]),
  input: z.record(z.string(), z.unknown()).default({}),
  note: z.string().trim().max(200).default(''),
});
export type PcProcedureStep = z.infer<typeof pcProcedureStep>;

export const savePcProcedureInput = z.preprocess(
  // 예전 형식(한 단계: kind·input)도 받는다
  (v) => (v && typeof v === 'object' && !('steps' in v) && 'kind' in v ? { ...v, steps: [{ kind: (v as { kind: unknown }).kind, input: (v as { input?: unknown }).input ?? {} }] } : v),
  z.object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(1000).default(''),
    steps: z.array(pcProcedureStep).min(1).max(PC_PROCEDURE_STEPS_MAX),
    /** 결과를 어떻게 쓰는지 등 사람이 적는 다음 단계 */
    followUp: z.string().trim().max(1000).default(''),
  }),
);

/** 절차 입력의 날짜 자리 표시. `{어제}` → 2026-12-19, `{지난달 첫날 YYYYMMDD}` → 20261101 처럼 뒤에 형식을 붙일 수 있다 */
export const pcDateWords = ['오늘', '어제', '이번 달 첫날', '지난달 첫날', '지난달 끝날'] as const;
const DATE_TOKEN = new RegExp(`\\{(${pcDateWords.join('|')})(?: ((?:YYYY|YY|MM|DD|[-./])+))?\\}`, 'g');

function dateOf(word: (typeof pcDateWords)[number], now: Date) {
  const k = new Date(now.getTime() + 9 * 3600_000); // 한국 시간의 날짜
  const y = k.getUTCFullYear();
  const m = k.getUTCMonth();
  const d = k.getUTCDate();
  if (word === '오늘') return [y, m, d] as const;
  if (word === '어제') {
    const t = new Date(Date.UTC(y, m, d - 1));
    return [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()] as const;
  }
  if (word === '이번 달 첫날') return [y, m, 1] as const;
  const first = new Date(Date.UTC(y, m - 1, 1));
  if (word === '지난달 첫날') return [first.getUTCFullYear(), first.getUTCMonth(), 1] as const;
  const last = new Date(Date.UTC(y, m, 0));
  return [last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()] as const;
}

/** 글 안의 날짜 자리 표시를 실제 날짜로 바꾼다. 형식을 적지 않으면 YYYY-MM-DD */
export function fillPcDateText(text: string, now: Date) {
  return text.replace(DATE_TOKEN, (_all, word: (typeof pcDateWords)[number], format?: string) => {
    const [y, m, d] = dateOf(word, now);
    const two = (n: number) => String(n).padStart(2, '0');
    return (format ?? 'YYYY-MM-DD').replace(/YYYY|YY|MM|DD/g, (t) => (t === 'YYYY' ? String(y) : t === 'YY' ? two(y % 100) : t === 'MM' ? two(m + 1) : two(d)));
  });
}

/** 단계 입력의 모든 글 값에 날짜 자리 표시를 채운다 */
export function fillPcDates(input: Record<string, unknown>, now: Date): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' ? fillPcDateText(v, now) : v]));
}

/** 멈춘 절차 실행을 이어 할 수 있는 시간 */
export const PC_RUN_RESUME_MS = 24 * 3600_000;
/** 멈춘 단계를 다시 하거나(retry), 사람이 처리한 것으로 보고 다음 단계부터(next) */
export const resumePcRunInput = z.object({ from: z.enum(['retry', 'next']) });

/** PC 와 서버 시계 차이를 봐주는 폭 */
export const PC_SOURCE_CLOCK_SLACK_MS = 10 * 60_000;
/**
 * 이번 실행에서 읽은 파일이 실행 전 것인지. 앞 단계에 화면 조작(내보내기 등 확인이 필요한 단계)이 있는 절차에서만 본다:
 * 그 절차는 파일을 새로 만들려는 것이므로, 실행 시작 전에 고친 파일이면 지난 자료를 다시 읽은 것이다.
 * 파일 수정 시각을 알리지 않는 예전 연결 프로그램 결과는 판단하지 않는다(false).
 */
export function pcSourceStale(result: unknown, run: { createdAt: Date; steps: { kind: string }[] } | null | undefined, stepIndex: number | null | undefined) {
  if (!run || stepIndex == null) return false;
  const at = (result as { modifiedAt?: unknown } | null)?.modifiedAt;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return false;
  const made = run.steps.slice(0, stepIndex).some((s) => pcTasks[s.kind as PcTaskKind]?.risk === 'confirm');
  return made && Date.parse(at) < run.createdAt.getTime() - PC_SOURCE_CLOCK_SLACK_MS;
}

export const runPcProcedureInput = z.object({
  requestId: z.uuid(),
  procedureId: z.uuid(),
  /** 생략하면 내 지정 PC */
  deviceId: z.uuid().optional(),
});

export const pcRunStatuses = ['waiting_for_user', 'running', 'completed', 'failed', 'cancelled', 'needs_review'] as const;
export type PcRunStatus = (typeof pcRunStatuses)[number];
export const pcRunStatusLabel: Record<PcRunStatus, string> = {
  waiting_for_user: '확인 대기',
  running: '진행 중',
  completed: '완료',
  failed: '실패',
  cancelled: '취소',
  needs_review: '확인 필요',
};

export const pairPcInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/),
  name: z.string().trim().min(1).max(60),
  platform: z.enum(['windows', 'macos', 'linux']),
  agentVersion: z.string().trim().max(20),
});

export const pcJobResultInput = z.object({
  status: z.enum(['completed', 'failed']),
  result: z.unknown().optional(),
  error: z.object({ code: z.string().max(60), message: z.string().max(500) }).optional(),
});

export function parsePcTaskInput(kind: PcTaskKind, input: unknown) {
  return pcTaskInputs[kind].parse(input) as Record<string, unknown>;
}
