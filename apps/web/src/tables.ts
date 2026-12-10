/*
 * 손으로 쓴 표(`table.table-cards`)에 카드 보기 이름표를 붙인다.
 * 휴대폰에서 행이 카드로 바뀔 때 각 칸 앞에 머리글 이름이 보이도록 머리글 글자를 칸의 data-label 로 옮긴다.
 * DataTable 은 스스로 붙이므로(data-dt) 건너뛴다. 이미 data-label 이 있는 칸은 그대로 둔다.
 */
function label(table: HTMLTableElement) {
  const head = table.tHead?.rows[0];
  if (!head) return;
  const names: string[] = [];
  for (const th of Array.from(head.cells)) {
    const name = th.dataset.label ?? (th.textContent ?? '').trim();
    for (let i = 0; i < th.colSpan; i++) names.push(name);
  }
  for (const body of Array.from(table.tBodies)) {
    for (const tr of Array.from(body.rows)) {
      let col = 0;
      for (const td of Array.from(tr.cells)) {
        if (td.colSpan === 1 && !td.hasAttribute('data-label') && names[col]) td.setAttribute('data-label', names[col]!);
        col += td.colSpan;
      }
    }
  }
}

export function installTableLabels(doc: Document = document) {
  let queued = false;
  const run = () => {
    queued = false;
    doc.querySelectorAll<HTMLTableElement>('table.table-cards:not([data-dt])').forEach(label);
  };
  const obs = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  });
  obs.observe(doc.body, { childList: true, subtree: true });
  run();
}
