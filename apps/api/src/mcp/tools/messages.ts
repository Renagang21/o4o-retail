import { z } from 'zod';
import { listStoreMessages, replyStoreMessage, replyStoreMessageInput, storeMessageKinds } from '../../modules/store-messages.js';
import { OVERWRITE, READ, tool } from '../define.js';

/**
 * 매장: 고객 문의 확인·답변. 소비자 쪽(문의 보내기·내 문의)은 사업체가 없어 mcp/tools/account.ts(공통 묶음).
 * ChatGPT 심사 제출본(legacy 55개)은 바꾸지 않으므로 legacy ChatGPT 연결에서는 뺀다.
 */
const NOT_CHATGPT = ['chatgpt'] as const;

export const messageTools = [
  tool({
    name: 'list_customer_messages',
    consent: 'retail:read',
    permission: 'messages.read',
    description: '매장이 받은 고객 문의·상품 구비 요청과 주고받은 글을 최근 50건까지 봅니다. open: true 면 매장이 답할 차례인 것만. 고객 이름·연락처는 없습니다.',
    input: {
      open: z.boolean().optional().describe('true 면 매장이 답할 차례인 것만'),
      kind: z.enum(storeMessageKinds).optional().describe('question(문의) 또는 stock_request(상품 구비 요청)만'),
    },
    hints: READ,
    pageLimit: 50,
    excludeFrom: NOT_CHATGPT,
    output: { list: '문의(id·종류·상품명·첫 글·상태·답할 차례·주고받은 글·마지막 답변)' },
    handle: ({ db, scope }, { open, kind }) => listStoreMessages(db, scope, { open, kind }),
  }),
  tool({
    name: 'reply_customer_message',
    consent: 'retail:write',
    permission: 'messages.write',
    description: '고객 문의에 답합니다(같은 문의에 여러 번 답할 수 있고, 보낸 답은 고칠 수 없음). messageId 는 list_customer_messages 로 확인하고, 보낼 답변을 사용자에게 확인받은 뒤 부르세요. 전화·계좌번호 같은 긴 숫자는 넣을 수 없습니다.',
    input: { messageId: z.uuid(), ...replyStoreMessageInput.shape },
    hints: OVERWRITE(false),
    excludeFrom: NOT_CHATGPT,
    output: { fields: { id: '문의 ID', body: '문의', reply: '보낸 답변', repliedAt: '답한 때' } },
    handle: ({ db, scope }, { messageId, reply }) => replyStoreMessage(db, scope, messageId, { reply }),
  }),
];
