import { useCallback, useState } from 'react';

/**
 * 목록의 검색·거르기 조건을 주소(?이름.키=값)에 남긴다. 새로 고침·뒤로 가기·링크 공유에도 같은 목록이 열린다.
 * 이름(ns)을 앞에 붙여 한 화면의 다른 목록·업무 위치(area·item·org)와 섞이지 않게 한다.
 * 기본값과 같은 조건은 주소에서 지운다(기본값이 아닌 빈 값, 예: '모든 상태'는 남긴다). 주소만 바꾸고(replaceState) 방문 기록은 늘리지 않는다.
 */
export function readListQuery<T extends Record<string, string>>(ns: string, defaults: T, search = window.location.search): T {
  const q = new URLSearchParams(search);
  const out = { ...defaults };
  for (const k of Object.keys(defaults) as (keyof T & string)[]) {
    const v = q.get(`${ns}.${k}`);
    if (v != null) out[k] = v as T[typeof k];
  }
  return out;
}

export function writeListQuery<T extends Record<string, string>>(ns: string, value: T, defaults: T) {
  const q = new URLSearchParams(window.location.search);
  for (const k of Object.keys(defaults)) {
    const v = value[k] ?? '';
    if (v === defaults[k]) q.delete(`${ns}.${k}`);
    else q.set(`${ns}.${k}`, v);
  }
  const s = q.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}${window.location.hash}`);
}

export function useListQuery<T extends Record<string, string>>(ns: string, defaults: T): [T, (patch: Partial<T>) => void, () => void] {
  const [value, setValue] = useState<T>(() => readListQuery(ns, defaults));
  const set = useCallback(
    (patch: Partial<T>) =>
      setValue((prev) => {
        const next = { ...prev, ...patch } as T;
        writeListQuery(ns, next, defaults);
        return next;
      }),
    // defaults 는 화면마다 고정값이라 의존성에서 뺀다
    [ns],
  );
  const reset = useCallback(() => set(defaults), [set]);
  return [value, set, reset];
}
