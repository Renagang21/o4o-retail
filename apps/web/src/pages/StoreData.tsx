import { STORE_DATA_ROWS_MAX, storeDataKindLabel, type StoreDataKind, type StoreDataRow } from '@o4o-retail/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, downloadFile, type MembershipView } from '../api';
import { recallColumns, rememberColumns, REMEMBERED_NOTE } from '../parts/sheetLayout';
import { LABELS, barcodeText, columnLetter, guessColumn, readSpreadsheet, takePcSheet, textOf, type Cell, type SheetFile } from '../sheet';
import { Badge, DataTable, Empty, ErrorNote, ListWorkspace, Section, confirmDialog, formatDate, formatWon, listState, useAction, useLoad, usePage } from '../ui';

/*
 * 매장 판매·재고 수집 (대표자 결정 12 A). POS 가 원본이다.
 * POS 가 내보낸 엑셀·CSV 또는 매장 PC 에서 읽은 표를 브라우저에서 읽어, 고른 열(날짜·바코드·상품명·수량·금액)만 보낸다.
 * 고객 이름·연락처 같은 열은 고르지 않으므로 서버로 가지 않는다.
 */

interface Settings {
  enabled: boolean;
  collectAmount: boolean;
}
interface Summary {
  from: string;
  to: string;
  daysWithData: number;
  total: { qty: number; amountWon: number | null };
  daily: { day: string; qty: number; amountWon: number | null; items: number }[];
  top: { itemKey: string; name: string | null; barcode: string | null; productId: string | null; qty: number; amountWon: number | null }[];
  latestSalesDay: string | null;
  latestStockDay: string | null;
}
/** 추천 상품을 공급하는 곳(공급가 낮은 순) */
interface Offer {
  supplierOrgId: string;
  supplierName: string;
  supplyPriceWon: number;
}
interface Recommendation {
  stockDay: string | null;
  salesFrom?: string;
  salesTo: string | null;
  notes: string[];
  items: { itemKey: string; name: string | null; barcode: string | null; productId: string | null; stock: number; sold: number; avgDaily: number; daysLeft: number | null; suggestQty: number; supplyOffers: number; offers: Offer[] }[];
}
interface ImportRow {
  id: string;
  kind: StoreDataKind;
  source: 'excel' | 'pc';
  fileName: string;
  from: string;
  to: string;
  items: number;
  matched: number;
  replaced: number;
  remaining: number;
  createdAt: string;
}

/** POS 는 바코드 대신 '상품코드' 열을 내보내는 경우가 많다 */
const CODE_LABEL = /바코드|상품\s*코드|코드|barcode|gtin|ean|upc|sku/i;
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const num = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });

/** 날짜 칸: 2026-12-08 · 2026.12.08 · 2026/12/8 · 20261208 · 엑셀 날짜 일련번호 */
export function dayOf(c: Cell): string | undefined {
  if (c == null) return undefined;
  if (typeof c === 'number') {
    if (c > 20000 && c < 80000) return new Date(Date.UTC(1899, 11, 30) + c * 86_400_000).toISOString().slice(0, 10);
    if (c >= 19000101 && c <= 29991231) c = String(c);
    else return undefined;
  }
  const s = String(c).trim();
  const m = s.match(/^(\d{4})[-./년\s]*(\d{1,2})[-./월\s]*(\d{1,2})/) ?? s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return undefined;
  return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
}
/** 수량·금액 칸: 1,234 · (12) · -12 · 12개 */
export function amountOf(c: Cell): number | undefined {
  if (c == null || typeof c === 'boolean') return undefined;
  if (typeof c === 'number') return Number.isFinite(c) ? c : undefined;
  const s = c.replace(/[,\s원개]/g, '');
  const neg = /^\(.*\)$/.test(s);
  const v = Number(neg ? s.slice(1, -1) : s);
  return Number.isFinite(v) && s !== '' ? (neg ? -v : v) : undefined;
}

export function StoreData({ m }: { m: MembershipView }) {
  const settings = useLoad(() => api<Settings>('/api/org/store-data/settings', { org: m.orgId }), [m.orgId]);
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);
  return (
    <>
      <SettingsCard m={m} settings={settings.data} reload={settings.reload} />
      <ErrorNote error={settings.error} loads={[settings]} />
      {settings.data?.enabled && <ImportCard m={m} settings={settings.data} onDone={changed} />}
      <SummaryCard m={m} version={version} />
      <RecommendCard m={m} version={version} />
      <ImportsCard m={m} version={version} onChange={changed} />
    </>
  );
}

function SettingsCard({ m, settings: loaded, reload }: { m: MembershipView; settings: Settings | null; reload: () => Promise<void> }) {
  const action = useAction();
  // 누르자마자 바뀐 상태를 보이고, 저장에 실패하면 서버 값으로 되돌린다
  const [local, setLocal] = useState<Settings | null>(null);
  const settings = local ?? loaded;
  const save = (next: Settings) => {
    setLocal(next);
    return action.run(async () => {
      try {
        await api('/api/org/store-data/settings', { method: 'POST', org: m.orgId, body: next });
        await reload();
      } finally {
        setLocal(null);
      }
    });
  };
  const owner = m.role === 'owner';
  return (
    <Section title="판매·재고 수집" aside={settings && <Badge tone={settings.enabled ? 'ok' : 'neutral'}>{settings.enabled ? '수집 중' : '꺼짐'}</Badge>}>
      <p className="small muted">
        POS 가 원본입니다. POS 가 내보낸 판매·재고 엑셀(CSV)이나 매장 PC 에서 읽은 표를 가져와 판매 분석과 발주 추천에 씁니다. 별도 재고 장부를 만들지 않고,
        같은 기간을 다시 가져오면 그 기간 기록을 바꿉니다. 날짜·바코드(코드)·상품명·수량{settings?.collectAmount ? '·금액' : ''} 열만 보내고, 고객 정보 열은 보내지 않습니다.
      </p>
      {settings && (
        <div className="row-actions">
          <label className="check">
            <input type="checkbox" checked={settings.enabled} disabled={!owner || action.busy} onChange={(e) => void save({ ...settings, enabled: e.target.checked })} />
            수집 사용
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.collectAmount}
              disabled={!owner || action.busy || !settings.enabled}
              onChange={(e) => void save({ ...settings, collectAmount: e.target.checked })}
            />
            판매 금액(매출액)도 받기
          </label>
          {!owner && <span className="small muted">수집 사용·받을 항목은 경영자가 정합니다.</span>}
        </div>
      )}
      <ErrorNote error={action.error} />
    </Section>
  );
}

type Cols = { day: number; barcode: number; name: number; qty: number; amount: number };

function ImportCard({ m, settings, onDone }: { m: MembershipView; settings: Settings; onDone: () => void }) {
  const [kind, setKind] = useState<StoreDataKind>('sales');
  const [sheet, setSheet] = useState<SheetFile | null>(null);
  const [cols, setCols] = useState<Cols>({ day: -1, barcode: -1, name: -1, qty: -1, amount: -1 });
  const [from, setFrom] = useState(kstToday());
  const [to, setTo] = useState(kstToday());
  const [notice, setNotice] = useState<string | null>(null);
  const action = useAction();

  const adopt = async (s: SheetFile) => {
    setSheet(s);
    const guess = {
      day: guessColumn(s.header, LABELS.day),
      barcode: guessColumn(s.header, CODE_LABEL),
      name: guessColumn(s.header, LABELS.name),
      qty: guessColumn(s.header, LABELS.qty),
      amount: guessColumn(s.header, LABELS.amount),
    };
    setCols(guess);
    // 같은 양식(POS 내보내기 등)을 전에 맞춰 두었으면 그 칸을 쓴다
    const r = await recallColumns(m.orgId, kind, s.header, guess);
    const c = r.cols;
    if (r.remembered) {
      setCols(c);
      setNotice(REMEMBERED_NOTE);
    }
    const days = c.day >= 0 ? s.rows.map((row) => dayOf(row.cells[c.day] ?? null)).filter((d): d is string => !!d).sort() : [];
    if (days.length) {
      setFrom(days[0]!);
      setTo(days[days.length - 1]!);
    }
  };
  useEffect(() => {
    const s = takePcSheet('sales');
    if (!s) return;
    setNotice(`매장 PC 에서 읽은 ${s.fileName} 를 불러왔습니다.`);
    void adopt(s);
  }, []);

  const parsed = useMemo(() => {
    const rows: StoreDataRow[] = [];
    const bad: { row: number; reason: string }[] = [];
    if (!sheet) return { rows, bad };
    const useAmount = kind === 'sales' && settings.collectAmount && cols.amount >= 0;
    for (const r of sheet.rows) {
      const cell = (i: number) => (i >= 0 ? (r.cells[i] ?? null) : null);
      const qty = amountOf(cell(cols.qty));
      const barcode = barcodeText(cell(cols.barcode));
      const name = textOf(cell(cols.name));
      if (!barcode && !name) continue; // 합계 줄·빈 줄
      if (qty === undefined) {
        bad.push({ row: r.row, reason: '수량이 숫자가 아닙니다' });
        continue;
      }
      const row: StoreDataRow = { qty, ...(barcode ? { barcode: barcode.slice(0, 60) } : {}), ...(name ? { name: name.slice(0, 200) } : {}) };
      if (kind === 'sales' && cols.day >= 0) {
        const d = dayOf(cell(cols.day));
        if (!d) {
          bad.push({ row: r.row, reason: '날짜를 읽을 수 없습니다' });
          continue;
        }
        row.day = d;
      }
      if (useAmount) {
        const a = amountOf(cell(cols.amount));
        if (a !== undefined) row.amountWon = Math.round(a);
      }
      rows.push(row);
    }
    return { rows, bad };
  }, [sheet, cols, kind, settings.collectAmount]);
  // 날짜 열 없이 여러 날을 고르면 서버가 모든 줄을 거절한다(어느 날 판매인지 모름). 화면에서 먼저 막는다
  const needDay = kind === 'sales' && from !== to && parsed.rows.some((r) => !r.day);

  const open = (file: File) =>
    action.run(async () => {
      setNotice(null);
      await adopt(await readSpreadsheet(file, [LABELS.day, CODE_LABEL, LABELS.name, LABELS.qty, LABELS.amount]));
    });
  const send = () =>
    action.run(async () => {
      if (!sheet || sheet.truncated) return;
      if (parsed.rows.length > STORE_DATA_ROWS_MAX) throw new Error(`한 번에 ${STORE_DATA_ROWS_MAX}줄까지 가져옵니다. 기간을 나눠 내보내 주세요.`);
      const end = kind === 'stock' ? from : to;
      if (!(await confirmDialog(`${from}${end !== from ? ` ~ ${end}` : ''} ${storeDataKindLabel[kind]} 기록을 이 파일 내용(${parsed.rows.length}줄)으로 바꿉니다.`))) return;
      const r = await api<{ items: number; matched: number; replaced: number }>('/api/org/store-data/import', {
        method: 'POST',
        org: m.orgId,
        body: { kind, fileName: sheet.fileName.slice(0, 200), from, to: end, rows: parsed.rows, ...(sheet.pcJobId ? { pcJobId: sheet.pcJobId } : {}) },
      });
      rememberColumns(m.orgId, kind, sheet.header, cols);
      setNotice(`${r.items}개 상품 기록을 저장했습니다(공통 상품 연결 ${r.matched}개${r.replaced ? `, 바뀐 기존 기록 ${r.replaced}줄` : ''}).`);
      setSheet(null);
      onDone();
    });

  const colSelect = (key: keyof Cols, label: string, optional = true) => (
    <label className="field">
      {label}
      <select value={cols[key]} onChange={(e) => setCols({ ...cols, [key]: Number(e.target.value) })}>
        {optional && <option value={-1}>(없음)</option>}
        {sheet?.header.map((h, i) => (
          <option key={i} value={i}>
            {columnLetter(i)} · {h}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Section title="POS 자료 가져오기">
      <div className="row-actions">
        <div className="tabs tabs-sm" role="tablist">
          {(['sales', 'stock'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'is-active' : ''} onClick={() => setKind(k)}>
              {storeDataKindLabel[k]}
            </button>
          ))}
        </div>
        <label className="field">
          파일 열기 <small className="muted">xlsx·csv. 파일은 이 브라우저에서만 읽습니다.</small>
          <input type="file" accept=".xlsx,.csv,.txt" disabled={action.busy} onChange={(e) => e.target.files?.[0] && void open(e.target.files[0])} />
        </label>
      </div>
      <p className="small muted">
        {kind === 'sales'
          ? '판매: 상품별 하루 판매 합계(또는 영수증 줄)를 가져옵니다. 같은 날 같은 상품은 합칩니다. 날짜 열이 없으면 기간을 하루로 정합니다.'
          : '재고: 기준일 하루의 상품별 현재 재고를 가져옵니다.'}{' '}
        매장 PC 의 ‘엑셀·CSV 읽기’ 결과에서 ‘판매·재고 수집으로 보내기’를 눌러도 됩니다.
      </p>
      {notice && <p className="note note-info" role="status">{notice}</p>}
      {sheet && (
        <>
          <p className="small">
            <strong>{sheet.fileName}</strong> · {sheet.rows.length}줄{sheet.truncated ? ' (앞부분만 읽음)' : ''}
            {sheet.pcJobId && <Badge>매장 PC</Badge>}
          </p>
          {sheet.truncated && (
            <p className="note note-warn" role="alert">
              파일 끝까지 읽지 못해(앞 {sheet.rows.length}줄만 읽음) 저장할 수 없습니다. 이대로 저장하면 마지막 날 판매가 빠진 채 그 기간 기록을 바꿉니다. 매장 PC 결과에서 ‘파일 전체 다시 읽기’를 누르거나, POS 에서 기간을 줄여 다시
              내보낸 파일을 가져오세요.
            </p>
          )}
          <div className="grid-3">
            {kind === 'sales' && colSelect('day', '날짜 열')}
            {colSelect('barcode', '바코드·상품코드 열')}
            {colSelect('name', '상품명 열')}
            {colSelect('qty', kind === 'sales' ? '판매 수량 열' : '재고 수량 열', false)}
            {kind === 'sales' && settings.collectAmount && colSelect('amount', '판매 금액 열')}
          </div>
          <div className="row-actions">
            <label className="field">
              {kind === 'sales' ? '기간 시작' : '재고 기준일'}
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            {kind === 'sales' && (
              <label className="field">
                기간 끝
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            )}
          </div>
          {needDay && (
            <div className="note note-warn" role="alert">
              날짜 열이 없으면 기간을 하루로 정해야 합니다(서버가 어느 날 판매인지 알 수 없습니다). 날짜 열을 고르거나 기간 시작과 끝을 같은 날로 맞추세요.
            </div>
          )}
          <p className="small">
            보낼 줄 <strong>{parsed.rows.length}</strong>
            {parsed.bad.length > 0 && <span className="text-warn"> · 확인 필요 {parsed.bad.length}줄(보내지 않음): {parsed.bad.slice(0, 5).map((b) => `${b.row}줄 ${b.reason}`).join(', ')}</span>}
          </p>
          <DataTable
            caption="보낼 줄 미리보기"
            rows={parsed.rows.slice(0, 8).map((r, i) => ({ i, r }))}
            rowKey={(x) => String(x.i)}
            columns={[
              ...(kind === 'sales' ? [{ key: 'day', header: '날짜', cell: (x: { r: (typeof parsed.rows)[number] }) => x.r.day ?? from }] : []),
              { key: 'code', header: '바코드·코드', cell: (x) => x.r.barcode ?? '—' },
              { key: 'name', header: '상품명', cell: (x) => x.r.name ?? '—' },
              { key: 'qty', header: '수량', num: true, cell: (x) => num(x.r.qty) },
              ...(kind === 'sales' && settings.collectAmount ? [{ key: 'amount', header: '금액', num: true, cell: (x: { r: (typeof parsed.rows)[number] }) => formatWon(x.r.amountWon) }] : []),
            ]}
          />
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy || sheet.truncated || !parsed.rows.length || cols.qty < 0 || needDay} onClick={() => void send()}>
              {storeDataKindLabel[kind]} 기록 저장
            </button>
            <button className="btn" onClick={() => setSheet(null)}>
              취소
            </button>
          </div>
        </>
      )}
      <ErrorNote error={action.error} />
    </Section>
  );
}

function SummaryCard({ m, version }: { m: MembershipView; version: number }) {
  const [days, setDays] = useState(30);
  const s = useLoad(() => api<Summary>(`/api/org/store-data/summary?days=${days}`, { org: m.orgId }), [m.orgId, days, version]);
  const d = s.data;
  const max = Math.max(1, ...(d?.daily.map((x) => x.qty) ?? []));
  return (
    <Section
      title="판매 요약"
      aside={
        <div className="tabs tabs-sm" role="tablist">
          {[7, 30, 90].map((n) => (
            <button key={n} role="tab" aria-selected={days === n} className={days === n ? 'is-active' : ''} onClick={() => setDays(n)}>
              {n}일
            </button>
          ))}
        </div>
      }
    >
      <ErrorNote error={s.error} loads={[s]} />
      {d && (
        <>
          <p>
            {d.from} ~ {d.to} · 판매 수량 <strong>{num(d.total.qty)}</strong>
            {d.total.amountWon !== null && (
              <>
                {' '}
                · 판매 금액 <strong>{formatWon(d.total.amountWon)}</strong>
              </>
            )}{' '}
            <span className="small muted">
              (자료 있는 날 {d.daysWithData}일 · 마지막 판매 자료 {d.latestSalesDay ?? '없음'} · 마지막 재고 {d.latestStockDay ?? '없음'})
            </span>
          </p>
          {!d.daily.length ? (
            <Empty>이 기간에 가져온 판매 자료가 없습니다.</Empty>
          ) : (
            <div className="grid-2">
              <div>
                <p className="small">날짜별</p>
                <DataTable
                  caption="날짜별 판매"
                  rows={d.daily}
                  rowKey={(x) => x.day}
                  columns={[
                    { key: 'day', header: '날짜', cell: (x) => x.day },
                    {
                      key: 'bar',
                      header: '',
                      className: 'bar-cell',
                      cell: (x) => <div aria-hidden className="bar-fill" style={{ width: `${Math.max(2, (x.qty / max) * 100)}%` }} />,
                    },
                    { key: 'qty', header: '수량', num: true, cell: (x) => num(x.qty) },
                    ...(d.total.amountWon !== null ? [{ key: 'amount', header: '금액', num: true, cell: (x: (typeof d.daily)[number]) => formatWon(x.amountWon) }] : []),
                  ]}
                />
              </div>
              <div>
                <p className="small">많이 팔린 상품</p>
                <DataTable
                  caption="많이 팔린 상품"
                  rows={d.top}
                  rowKey={(x) => x.itemKey}
                  columns={[
                    {
                      key: 'name',
                      header: '상품',
                      cell: (x) => (
                        <>
                          {x.name ?? x.barcode ?? '이름 없음'} {x.productId && <Badge tone="ok">상품 연결</Badge>}
                        </>
                      ),
                    },
                    { key: 'qty', header: '수량', num: true, cell: (x) => num(x.qty) },
                    ...(d.total.amountWon !== null ? [{ key: 'amount', header: '금액', num: true, cell: (x: (typeof d.top)[number]) => formatWon(x.amountWon) }] : []),
                  ]}
                />
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function RecommendCard({ m, version }: { m: MembershipView; version: number }) {
  const [coverDays, setCoverDays] = useState(14);
  const [days, setDays] = useState(28);
  const r = useLoad(() => api<Recommendation>(`/api/org/store-data/recommendations?days=${days}&coverDays=${coverDays}`, { org: m.orgId }), [m.orgId, days, coverDays, version]);
  const d = r.data;
  // 발주 초안에 담을 추천 상품: itemKey → 고른 공급자·수량
  const [pick, setPick] = useState<Record<string, { supplierOrgId: string; qty: string }>>({});
  const [made, setMade] = useState<number | null>(null);
  const requestIds = useRef<Record<string, string>>({});
  const draft = useAction();
  const picked = (d?.items ?? []).filter((x) => pick[x.itemKey] && x.productId);
  // 공급자별로 묶고, 같은 공통 상품이 두 줄이면 수량을 합친다
  const bySupplier = new Map<string, Map<string, number>>();
  for (const x of picked) {
    const p = pick[x.itemKey]!;
    const items = bySupplier.get(p.supplierOrgId) ?? new Map<string, number>();
    items.set(x.productId!, (items.get(x.productId!) ?? 0) + (Number(p.qty) || 0));
    bySupplier.set(p.supplierOrgId, items);
  }
  const badQty = picked.some((x) => { const q = Number(pick[x.itemKey]!.qty); return !(Number.isInteger(q) && q >= 1); });
  const makeDrafts = () =>
    draft.run(async () => {
      let count = 0;
      for (const [supplierOrgId, items] of bySupplier) {
        requestIds.current[supplierOrgId] ??= crypto.randomUUID();
        await api('/api/org/orders', {
          method: 'POST',
          org: m.orgId,
          body: {
            requestId: requestIds.current[supplierOrgId],
            supplierOrgId,
            memo: '발주 추천에서 만듦',
            items: [...items].map(([productId, quantity]) => ({ productId, quantity })),
          },
        });
        delete requestIds.current[supplierOrgId];
        count += 1;
        // 만든 공급자 몫은 바로 빼서, 뒤에서 실패해 다시 눌러도 같은 초안이 두 번 생기지 않게
        setPick((cur) => Object.fromEntries(Object.entries(cur).filter(([, v]) => v.supplierOrgId !== supplierOrgId)));
      }
      setMade(count);
    });
  return (
    <Section title="발주 추천">
      <p className="small muted">
        최근 {days}일 평균 판매량으로 {coverDays}일치를 갖추려면 더 필요한 수량입니다(평균 × 일수 − 최근 재고). 계산값이므로 행사·계절을 보고 사람이 정하세요. 공급 상품이 있는 줄은 골라서 공급자별 발주 초안을 바로 만들 수 있고, 보내기는 ‘발주’ 화면에서 확인한 뒤 합니다.
      </p>
      <div className="row-actions">
        <label className="field">
          평균 계산 기간(일)
          <input type="number" min={7} max={90} value={days} onChange={(e) => setDays(Math.min(90, Math.max(7, Number(e.target.value) || 28)))} />
        </label>
        <label className="field">
          갖출 일수
          <input type="number" min={1} max={60} value={coverDays} onChange={(e) => setCoverDays(Math.min(60, Math.max(1, Number(e.target.value) || 14)))} />
        </label>
      </div>
      <ErrorNote error={r.error} loads={[r]} />
      {d?.notes.map((n) => (
        <p key={n} className="small text-warn">
          {n}
        </p>
      ))}
      {d && d.stockDay && (
        <p className="small muted">
          재고 기준일 {d.stockDay} · 판매 {d.salesFrom} ~ {d.salesTo}
        </p>
      )}
      {d && d.stockDay && d.salesTo && !d.items.length && <Empty>지금 재고로 충분합니다.</Empty>}
      {d && d.items.length > 0 && (
        <DataTable
          caption="발주 추천"
          rows={d.items}
          rowKey={(x) => x.itemKey}
          columns={[
            {
              key: 'name',
              header: '상품',
              cell: (x) => (
                <>
                  {x.name ?? x.barcode ?? '이름 없음'}
                  {x.barcode && <div className="small muted">{x.barcode}</div>}
                </>
              ),
            },
            { key: 'stock', header: '재고', num: true, cell: (x) => num(x.stock) },
            { key: 'avg', header: '하루 평균', num: true, cell: (x) => num(x.avgDaily) },
            { key: 'left', header: '남은 일수', num: true, cell: (x) => (x.daysLeft === null ? '—' : `${num(x.daysLeft)}일`) },
            { key: 'suggest', header: '추천 수량', num: true, cell: (x) => <strong>{num(x.suggestQty)}</strong> },
            {
              key: 'pick',
              header: '발주 초안에 담기',
              cell: (x) =>
                    x.offers.length > 0 ? (
                      <div className="form-inline">
                        <label>
                          <input
                            type="checkbox"
                            checked={!!pick[x.itemKey]}
                            onChange={(e) =>
                              setPick((cur) => {
                                const next = { ...cur };
                                if (e.target.checked) next[x.itemKey] = { supplierOrgId: x.offers[0]!.supplierOrgId, qty: String(x.suggestQty) };
                                else delete next[x.itemKey];
                                return next;
                              })
                            }
                          />{' '}
                          담기
                        </label>
                        {pick[x.itemKey] && (
                          <>
                            <select
                              aria-label={`${x.name ?? x.barcode ?? '상품'} 공급자`}
                              value={pick[x.itemKey]!.supplierOrgId}
                              onChange={(e) => setPick((cur) => ({ ...cur, [x.itemKey]: { ...cur[x.itemKey]!, supplierOrgId: e.target.value } }))}
                            >
                              {x.offers.map((o) => (
                                <option key={o.supplierOrgId} value={o.supplierOrgId}>
                                  {o.supplierName} · {formatWon(o.supplyPriceWon)}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              className="input-qty"
                              min={1}
                              max={100000}
                              aria-label={`${x.name ?? x.barcode ?? '상품'} 발주 수량`}
                              value={pick[x.itemKey]!.qty}
                              onChange={(e) => setPick((cur) => ({ ...cur, [x.itemKey]: { ...cur[x.itemKey]!, qty: e.target.value } }))}
                            />
                          </>
                        )}
                      </div>
                    ) : (
                      <span className="small muted">{x.productId ? '공급 상품 없음' : '공통 상품 미연결'}</span>
                    ),
            },
          ]}
        />
      )}
      {picked.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="발주 초안 만들기">
          <strong>
            {picked.length}개 상품 · 공급자 {bySupplier.size}곳
          </strong>
          <button className="btn btn-primary btn-sm" disabled={draft.busy || badQty} onClick={makeDrafts}>
            발주 초안 만들기
          </button>
          {badQty && <span className="small text-warn">수량은 1 이상의 정수로 적어 주세요.</span>}
        </div>
      )}
      <ErrorNote error={draft.error} />
      {made !== null && (
        <p className="note note-ok" role="status">
          발주 초안 {made}건을 만들었습니다. 아직 공급자에게 보내지 않았습니다.{' '}
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent('o4o:tab', { detail: 'orders' }))}>
            발주 화면에서 확인·보내기
          </button>
        </p>
      )}
    </Section>
  );
}

function ImportsCard({ m, version, onChange }: { m: MembershipView; version: number; onChange: () => void }) {
  const list = useLoad(() => api<ImportRow[]>('/api/org/store-data/imports', { org: m.orgId }), [m.orgId, version]);
  const action = useAction();
  const remove = (i: ImportRow) =>
    action.run(async () => {
      if (!(await confirmDialog(`${i.fileName} 가져오기를 취소하고 남아 있는 기록 ${i.remaining}줄을 지울까요?`, { danger: true, confirmLabel: '지우기' }))) return;
      await api(`/api/org/store-data/imports/${i.id}`, { method: 'DELETE', org: m.orgId });
      onChange();
    });
  const page = usePage(list.data);
  const csv = (i: ImportRow) => action.run(() => downloadFile(`/api/org/store-data/export?kind=${i.kind}&from=${i.from}&to=${i.to}`, m.orgId, `${i.kind}-${i.from}-${i.to}.csv`));
  return (
    <ListWorkspace
      title="가져온 기록"
      {...listState(list)}
      isEmpty={list.data?.length === 0}
      emptyMessage="아직 가져온 자료가 없습니다."
      pagination={page.pagination}
    >
      <ErrorNote error={action.error} />
      <DataTable
        caption="가져온 기록"
        rows={page.rows}
        rowKey={(i) => i.id}
        columns={[
          { key: 'file', header: '파일', cell: (i) => i.fileName, sort: (i) => i.fileName },
          {
            key: 'kind',
            header: '종류',
            cell: (i) => (
              <>
                {storeDataKindLabel[i.kind]} {i.source === 'pc' && <Badge>매장 PC</Badge>}
              </>
            ),
          },
          { key: 'range', header: '기간', cell: (i) => (i.from === i.to ? i.from : `${i.from} ~ ${i.to}`), sort: (i) => i.from },
          {
            key: 'items',
            header: '상품',
            num: true,
            cell: (i) => (
              <>
                {i.items} <span className="small muted">(연결 {i.matched})</span>
              </>
            ),
            sort: (i) => i.items,
          },
          { key: 'remaining', header: '남은 줄', num: true, cell: (i) => i.remaining, sort: (i) => i.remaining },
          { key: 'date', header: '가져온 때', className: 'small', cell: (i) => formatDate(i.createdAt), sort: (i) => i.createdAt },
        ]}
        menu={(i) => ({
          name: i.fileName,
          inline: { label: 'CSV', onClick: () => void csv(i) },
          actions: [{ label: '가져오기 취소', danger: true, hidden: i.remaining === 0, onClick: () => void remove(i) }],
        })}
      />
    </ListWorkspace>
  );
}
