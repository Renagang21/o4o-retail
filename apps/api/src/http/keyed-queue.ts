/**
 * 같은 키의 작업을 이 프로세스 안에서 한 줄로 세운다(키가 다르면 동시에 돈다).
 * DB 연결을 잡지 않으므로 연결 풀과 교착되지 않는다. 끝난 키는 지워 메모리가 늘지 않는다.
 */
export function keyedQueue() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const prev = tails.get(key) ?? Promise.resolve();
      const result = prev.then(task, task);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
    /** 시험용: 줄을 선 키 수 */
    get size() {
      return tails.size;
    },
  };
}
