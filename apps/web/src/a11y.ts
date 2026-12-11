/*
 * 화면 전체에 한 번 거는 키보드 도움.
 * 탭 줄(role="tablist"): ←→(세로 줄은 ↑↓)·Home·End 로 옆 탭으로 옮기고 바로 고른다(WAI-ARIA 탭 자동 선택 방식).
 * 탭을 고르면(마우스·키보드) 가로로 넘치는 줄에서 그 탭이 보이게 옮긴다.
 * 화면마다 따로 만들지 않도록 문서 한 곳에서 처리한다.
 */
const TAB = '[role="tab"]:not([disabled])';

function tabsOf(list: Element): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(TAB)).filter((t) => t.closest('[role="tablist"]') === list);
}

function reveal(el: HTMLElement) {
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

export function installKeyboardHelpers(doc: Document = document) {
  doc.addEventListener('keydown', (e) => {
    const tab = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(TAB);
    const list = tab?.closest('[role="tablist"]');
    if (!tab || !list) return;
    const vertical = list.getAttribute('aria-orientation') === 'vertical';
    const next = vertical ? 'ArrowDown' : 'ArrowRight';
    const prev = vertical ? 'ArrowUp' : 'ArrowLeft';
    const tabs = tabsOf(list);
    const at = tabs.indexOf(tab);
    let to = -1;
    if (e.key === next) to = (at + 1) % tabs.length;
    else if (e.key === prev) to = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tabs.length - 1;
    const target = tabs[to];
    if (!target) return;
    e.preventDefault();
    target.focus();
    target.click();
    reveal(target);
  });
  doc.addEventListener('click', (e) => {
    const tab = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(TAB);
    if (tab?.closest('[role="tablist"]')) reveal(tab);
  });
}

/** 처음 그릴 때 이미 골라진 탭이 가로로 넘치는 줄 밖에 있으면 보이게 옮긴다 */
export function revealSelectedTabs(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"][aria-selected="true"]').forEach(reveal);
}

/**
 * 한글 입력 중(글자 조합 중)인 키 입력인지. Enter 로 보내기·저장하는 입력칸은 이것이 참이면 무시한다.
 * 조합 중 Enter 를 처리하면 마지막 글자가 빠지거나 두 번 보내진다(디자인 기준서 5장).
 */
export const isImeComposing = (e: { nativeEvent?: { isComposing?: boolean }; isComposing?: boolean; keyCode?: number }) =>
  Boolean(e.nativeEvent?.isComposing ?? e.isComposing) || e.keyCode === 229;
