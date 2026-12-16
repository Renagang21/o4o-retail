import { serviceNames } from '@o4o-retail/shared';

/**
 * 메일·카카오 알림·공개 페이지에 쓰는 서비스 이름(O4O Retail·retailtok). 같은 서비스를 이름만 달리 낸다(대표자 결정 2026-12-16).
 * 서버 하나는 서비스 하나만 내므로 buildApp 이 시작할 때 한 번 정한다.
 */
let current: string = serviceNames['o4o-retail'];
export function configureServiceName(service: keyof typeof serviceNames) {
  current = serviceNames[service];
}
export const serviceName = () => current;
