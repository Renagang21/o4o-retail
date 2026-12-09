/** 인쇄용 발주서: 새 창에 간단한 문서를 만들어 브라우저 인쇄(또는 PDF 저장)를 연다 */
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const won = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('ko-KR')}원`);
const day = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '—');

export interface OrderSheet {
  id: string;
  statusLabel: string;
  submittedAt: string | null;
  from: { name: string; address?: string | null; phone?: string | null };
  to: { name: string; address?: string | null; phone?: string | null };
  items: { name: string; barcode: string | null; code?: string | null; quantity: number; requestedQuantity?: number | null; unitPriceWon: number | null }[];
  totalWon: number | null;
  /** 조합 공급 조건 발주: 조합 이름·배송비 */
  cooperativeName?: string | null;
  shippingFeeWon?: number | null;
  memo: string | null;
  adjustNote?: string | null;
}

export function orderSheetHtml(o: OrderSheet) {
  const party = (title: string, p: OrderSheet['from']) =>
    `<div class="party"><h2>${esc(title)}</h2><p><b>${esc(p.name)}</b></p><p>${esc(p.address || '주소 없음')}</p><p>${esc(p.phone || '전화 없음')}</p></div>`;
  const rows = o.items
    .map(
      (i, n) =>
        `<tr><td>${n + 1}</td><td>${esc(i.name)}</td><td>${esc(i.code ?? '')}</td><td>${esc(i.barcode ?? '')}</td><td class="num">${
          i.requestedQuantity != null ? `${i.requestedQuantity} → ` : ''
        }${i.quantity}</td><td class="num">${won(i.unitPriceWon)}</td><td class="num">${i.unitPriceWon == null ? '—' : won(i.unitPriceWon * i.quantity)}</td></tr>`,
    )
    .join('');
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>발주서 ${esc(o.id.slice(0, 8))}</title><style>
body{font-family:system-ui,sans-serif;margin:24px;color:#111}h1{font-size:22px;margin:0 0 4px}h2{font-size:13px;margin:0 0 4px;color:#555}
.meta{color:#555;font-size:12px;margin-bottom:16px}.parties{display:flex;gap:24px;margin-bottom:16px}.party{flex:1;border:1px solid #ccc;padding:8px 12px}.party p{margin:2px 0;font-size:13px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}.num{text-align:right}tfoot td{font-weight:bold}
.note{font-size:12px;margin-top:12px}@media print{button{display:none}}</style></head><body>
<button onclick="print()">인쇄</button>
<h1>발주서</h1><div class="meta">번호 ${esc(o.id)} · 상태 ${esc(o.statusLabel)} · 보낸 시각 ${esc(day(o.submittedAt))}</div>
<div class="parties">${party('발주(매장)', o.from)}${party('공급자', o.to)}</div>
<table><thead><tr><th>#</th><th>상품</th><th>공급자 코드</th><th>바코드</th><th class="num">수량</th><th class="num">공급가</th><th class="num">금액</th></tr></thead>
<tbody>${rows}</tbody><tfoot><tr><td colspan="6">합계</td><td class="num">${won(o.totalWon)}</td></tr>${o.shippingFeeWon != null ? `<tr><td colspan="6">배송비${o.cooperativeName ? ` (${esc(o.cooperativeName)} 조합 조건)` : ''}</td><td class="num">${won(o.shippingFeeWon)}</td></tr>` : ''}</tfoot></table>
${o.adjustNote ? `<p class="note">수량 조정 사유: ${esc(o.adjustNote)}</p>` : ''}${o.memo ? `<p class="note">메모: ${esc(o.memo)}</p>` : ''}
<p class="note">대금은 O4O 밖에서 매장과 공급자가 직접 주고받습니다.</p></body></html>`;
}

export function printOrderSheet(o: OrderSheet) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(orderSheetHtml(o));
  w.document.close();
  w.focus();
  return true;
}
