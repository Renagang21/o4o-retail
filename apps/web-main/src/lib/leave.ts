import { ACCOUNT_CENTER } from '@o4o-retail/web-shared/site';

/** 다른 사이트로 넘긴다(뒤로 가기에 이 주소를 남기지 않음). 테스트에서 바꿔 끼울 수 있게 따로 둔다. */
export function leaveTo(url: string) {
  window.location.replace(url);
}

/** 계정 센터의 같은 경로 — 쿼리와 fragment(메일 링크 토큰)는 그대로 붙인다. */
export function accountCenterUrl(path: string, search: string, hash: string): string {
  return `${ACCOUNT_CENTER.home}${path}${search}${hash}`;
}
