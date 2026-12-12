/** 연결 종류 판정은 업무 모듈(AI 연결 상태)도 쓰므로 기반 계층(../ai-channel.ts)에 둔다. MCP 쪽은 그대로 여기서 가져온다 */
export { aiChannelLabel, aiChannelOf, isChatGptCallback } from '../ai-channel.js';
