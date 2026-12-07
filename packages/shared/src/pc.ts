import { z } from 'zod';

/*
 * 매장 PC 연결·업무자동화 (약국 O4O local-agent · remote_pc_jobs 계승, 최신 정책 반영).
 * - 매장 PC 의 연결 프로그램(pc-agent)은 사람 로그인과 별개의 PC 자격증명으로 접속한다(일회용 연결 코드로 발급).
 * - 서버는 정해진 업무 종류만 요청할 수 있다. 폴더·프로그램은 PC 쪽에서 사용자가 등록한 별칭으로만 가리킨다
 *   (서버·AI 가 임의 경로·명령을 보내지 못한다).
 * - 위험한 업무(웹 열기·프로그램 실행)는 사람이 화면에서 확인해야 실행된다. 외부·내장 AI 는 확인할 수 없다.
 * - 실행 중 연결이 끊긴 위험 업무는 자동으로 다시 실행하지 않고 '확인 필요(needs_review)'로 둔다.
 * - POS·ERP 프로그램별 전용 연결은 만들지 않는다. 기존 프로그램은 '등록한 프로그램 실행'과 파일(엑셀) 읽기로 쓴다.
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

export const pcTaskInputs = {
  'system.info': z.object({}).strict(),
  'files.list': z.object({ folder: alias, extension: z.enum(['xlsx', 'xls', 'csv', 'txt', 'pdf', 'jpg', 'png']).optional() }).strict(),
  'excel.read': z
    .object({ folder: alias, file: fileName, sheet: z.union([z.string().trim().min(1).max(60), z.number().int().min(1).max(50)]).optional(), maxRows: z.number().int().min(1).max(2000).default(500) })
    .strict(),
  'web.open': z.object({ url: z.url({ protocol: /^https$/ }).max(2000) }).strict(),
  'program.run': z.object({ program: alias }).strict(),
} as const;
export type PcTaskKind = keyof typeof pcTaskInputs;
export const pcTaskKinds = Object.keys(pcTaskInputs) as PcTaskKind[];

export const pcTasks: Record<PcTaskKind, { label: string; risk: 'read' | 'confirm'; guide: string }> = {
  'system.info': { label: 'PC 상태 확인', risk: 'read', guide: '연결 프로그램 버전·운영체제·등록한 폴더/프로그램 별칭을 확인합니다.' },
  'files.list': { label: '폴더 파일 목록', risk: 'read', guide: 'PC 에 등록한 폴더(별칭)의 파일 이름·크기·수정일을 봅니다. 하위 폴더는 보지 않습니다.' },
  'excel.read': { label: '엑셀·CSV 읽기', risk: 'read', guide: '등록한 폴더의 엑셀/CSV 파일을 표로 읽어 옵니다. POS·거래처 프로그램이 내보낸 파일을 상품 정리·매입 분석에 씁니다.' },
  'web.open': { label: '웹 페이지 열기', risk: 'confirm', guide: 'PC 의 기본 브라우저로 https 주소를 엽니다. 사람이 화면에서 확인해야 실행됩니다.' },
  'program.run': { label: '등록한 프로그램 실행', risk: 'confirm', guide: 'PC 에 등록한 프로그램(별칭)을 실행합니다. 인자는 보낼 수 없습니다. 사람이 화면에서 확인해야 실행됩니다.' },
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

export const savePcProcedureInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1000).default(''),
  kind: z.enum(pcTaskKinds as [PcTaskKind, ...PcTaskKind[]]),
  input: z.record(z.string(), z.unknown()).default({}),
  /** 결과를 어떻게 쓰는지 등 사람이 적는 다음 단계 */
  followUp: z.string().trim().max(1000).default(''),
});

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
