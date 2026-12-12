import { TRADE_DOCUMENT_FORMAT, tradeDocument, tradeDocumentStates } from '@o4o-retail/shared';
import { z } from 'zod';
import { getTradeDocument, listTradeDocuments, prepareTradeDocument } from '../../modules/ledger.js';
import { OVERWRITE, READ, tool } from '../define.js';

/** 매장 거래장(거래명세서 사진 → 초안) */
export const ledgerTools = [
  tool({
    name: 'prepare_trade_document',
    consent: 'ledger:write',
    permission: 'ledger.write',
    description: `거래명세서·납품서 사진을 읽은 결과로 매장 거래장 초안을 만들거나(documentId 없이) 고칩니다(documentId + expectedVersion). 형식 ${TRADE_DOCUMENT_FORMAT}.
- 품명·규격(packageText)·단위는 원문 그대로 적고, 묶음을 낱개로 바꾸는 등 환산하지 마세요.
- 금액·수량은 문자열 숫자("12000", "1.5"). 할인 등 줄 금액 조정은 amountAdjustment(음수 가능)와 adjustmentReason.
- statedLineTotal 은 명세서의 품목 합계(공급가액 합계)입니다. 세금 포함 청구액을 넣지 마세요.
- 읽지 못하거나 확실하지 않은 값은 null 로 두고 경로를 unresolved 에 적으세요. 예: "issuedOn", "rows.r3.quantity".
- 이 도구는 확정·발주·결제·재고 변경을 하지 않습니다. 사진은 사용자가 화면에서 붙입니다.
- 요청마다 새 requestId(UUID). 같은 requestId 재전송은 같은 결과를 돌려줍니다.
결과의 inspection.issues 를 사용자에게 알려 주세요.`,
    input: {
      requestId: z.uuid(),
      documentId: z.uuid().optional(),
      expectedVersion: z.number().int().min(1).optional(),
      document: tradeDocument,
    },
    hints: OVERWRITE(true),
    output: { fields: { id: '거래장 ID', state: '상태(draft)', version: '버전', document: '읽은 거래명세서', inspection: '점검 결과', screenUrl: '마무리할 화면 주소', nextAction: '다음에 할 일' } },
    handle: async ({ db, scope, channel, screenUrl }, input) => {
      const doc = await prepareTradeDocument(db, scope, input, channel);
      return { ...doc, screenUrl: screenUrl('ledger'), nextAction: `사용자에게 화면의 거래장에서 사진과 대조해 확인·확정하도록 안내하세요: ${screenUrl('ledger')}` };
    },
  }),
  tool({
    name: 'get_trade_document',
    consent: 'ledger:read',
    permission: 'ledger.read',
    description: '거래장 기록 하나를 내용·검사 결과(inspection)·version 과 함께 봅니다. 사진 원본은 돌려주지 않습니다.',
    input: { documentId: z.uuid() },
    hints: READ,
    output: { fields: { id: '거래장 ID', state: '상태', version: '버전', document: '거래명세서 내용', inspection: '점검 결과', photos: '사진' } },
    handle: ({ db, scope }, { documentId }) => getTradeDocument(db, scope, documentId),
  }),
  tool({
    name: 'list_trade_documents',
    consent: 'ledger:read',
    permission: 'ledger.read',
    description: '매장 거래장 목록(최근 500건). 상태·기간(거래일)으로 거를 수 있습니다. 합계는 lineTotal(모든 줄 금액을 알 때만)입니다.',
    input: {
      state: z.enum(tradeDocumentStates).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
    },
    hints: READ,
    pageLimit: 500,
    output: { list: '거래명세서(id·상태·판매처·발행일·합계)' },
    handle: ({ db, scope }, q) => listTradeDocuments(db, scope, q),
  }),
];
