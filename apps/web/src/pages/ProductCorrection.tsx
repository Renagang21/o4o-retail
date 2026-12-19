import { productCategories, productCategoryLabel, taxTypeLabel, taxTypes, type ProductCategory, type TaxType } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type MembershipView, type Product } from '../api';
import { Badge, DataTable, ErrorNote, Field, ListWorkspace, formatDate, listState, promptDialog, useAction, useLoad, usePage, useListQuery } from '../ui';

/*
 * 공통 상품 정보 정정 요청(5차 보완).
 * 매장·공급자: 상품 줄의 '정보 정정 요청' → 바꿀 칸과 이유를 보내고, 처리 결과는 '보낸 정정 요청'에서 본다.
 * 운영자: '공통 상품 정정 요청'에서 지금 값과 요청 값을 비교해 반영(값을 다듬을 수 있음) 또는 반려.
 */

type Fields = Partial<{ name: string; brand: string; barcode: string; category: ProductCategory; spec: string; taxType: TaxType }>;
const FIELD_LABEL: Record<keyof Fields, string> = { name: '상품명', brand: '브랜드', barcode: '바코드', category: '분류', spec: '규격', taxType: '과세' };
const KEYS = Object.keys(FIELD_LABEL) as (keyof Fields)[];
const statusBadge = { pending: ['검토 대기', 'warn'], applied: ['반영', 'ok'], rejected: ['반려', 'bad'] } as const;

const show = (k: keyof Fields, v: string | null | undefined) => {
  if (v == null || v === '') return '(비움)';
  if (k === 'category') return productCategoryLabel[v as ProductCategory] ?? v;
  if (k === 'taxType') return taxTypeLabel[v as TaxType] ?? v;
  return v;
};

/** 상품 줄 아래에 펼치는 정정 요청 양식. 지금 값을 채워 두고, 바뀐 칸만 보낸다 */
export function CorrectionForm({ m, product, onDone }: { m: MembershipView; product: Product; onDone: () => void }) {
  const init = { name: product.name, brand: product.brand ?? '', barcode: product.barcode ?? '', category: product.category ?? '', spec: product.spec ?? '', taxType: product.taxType ?? '' };
  const [form, setForm] = useState(init);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const action = useAction();
  const changed: Fields = {};
  for (const k of KEYS) if (form[k] !== init[k]) (changed as Record<string, string>)[k] = form[k];
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  if (sent)
    return (
      <p className="note note-ok" role="status">
        정정 요청을 보냈습니다. 운영자가 확인하면 알림으로 알려 드립니다.{' '}
        <button className="btn btn-sm" onClick={onDone}>
          닫기
        </button>
      </p>
    );
  return (
    <form
      className="stack"
      aria-label={`${product.name} 정보 정정 요청`}
      onSubmit={(e) => {
        e.preventDefault();
        void action.run(async () => {
          await api(`/api/org/products/${product.id}/corrections`, { method: 'POST', org: m.orgId, body: { fields: changed, note } });
          setSent(true);
        });
      }}
    >
      <p className="small muted">
        공통 상품 정보는 모든 매장·공급자가 같이 씁니다. 틀린 칸만 고쳐 보내면 운영자가 확인한 뒤 반영합니다(판매가는 여기서 바꾸지 않습니다).
      </p>
      <div className="grid-3">
        <Field label="상품명">
          <input value={form.name} maxLength={200} onChange={set('name')} />
        </Field>
        <Field label="브랜드">
          <input value={form.brand} maxLength={100} onChange={set('brand')} />
        </Field>
        <Field label="바코드" hint="포장에 적힌 숫자 8·12·13·14자리">
          <input value={form.barcode} inputMode="numeric" maxLength={14} onChange={set('barcode')} />
        </Field>
        <Field label="분류">
          <select value={form.category} onChange={set('category')}>
            <option value="">(정하지 않음)</option>
            {productCategories.map((c) => (
              <option key={c} value={c}>
                {productCategoryLabel[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="규격" hint="예: 500ml, 30개입">
          <input value={form.spec} maxLength={60} onChange={set('spec')} />
        </Field>
        <Field label="과세">
          <select value={form.taxType} onChange={set('taxType')}>
            <option value="">(정하지 않음)</option>
            {taxTypes.map((c) => (
              <option key={c} value={c}>
                {taxTypeLabel[c]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="이유" required hint="어디가 왜 틀렸는지(포장 표기·제조사 안내 등)">
        <textarea value={note} rows={2} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorNote error={action.error} />
      <div className="row-actions">
        <button className="btn btn-primary btn-sm" disabled={action.busy || !Object.keys(changed).length || note.trim().length < 2}>
          정정 요청 보내기
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onDone}>
          취소
        </button>
        {!Object.keys(changed).length && <span className="small muted">바꿀 칸을 고쳐 주세요.</span>}
      </div>
    </form>
  );
}

interface MyCorrection {
  id: string;
  product: { id: string; name: string; barcode: string | null };
  fields: Fields;
  note: string;
  status: keyof typeof statusBadge;
  appliedFields: Fields | null;
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

const summary = (f: Fields) =>
  KEYS.filter((k) => f[k] !== undefined)
    .map((k) => `${FIELD_LABEL[k]} → ${show(k, f[k])}`)
    .join(', ');

/** 우리 사업체가 보낸 정정 요청과 결과 */
export function MyCorrections({ m, version }: { m: MembershipView; version: number }) {
  const list = useLoad(() => api<MyCorrection[]>('/api/org/product-corrections', { org: m.orgId }), [m.orgId, version]);
  const page = usePage(list.data);
  if (!list.data?.length && !list.error) return null;
  return (
    <ListWorkspace title="보낸 정보 정정 요청" {...listState(list)} pagination={page.pagination}>
      <DataTable
        caption="보낸 정보 정정 요청"
        rows={page.rows}
        rowKey={(c) => c.id}
        columns={[
          { key: 'name', header: '상품', cell: (c) => c.product.name, sort: (c) => c.product.name },
          { key: 'fields', header: '요청', className: 'wrap', cell: (c) => summary(c.fields) },
          {
            key: 'answer',
            header: '답변',
            className: 'wrap',
            cell: (c) => c.resolution ?? (c.status === 'applied' && c.appliedFields ? summary(c.appliedFields) : ''),
          },
          { key: 'status', header: '상태', cell: (c) => <Badge tone={statusBadge[c.status][1]}>{statusBadge[c.status][0]}</Badge> },
          { key: 'date', header: '요청일', cell: (c) => formatDate(c.createdAt), sort: (c) => c.createdAt },
        ]}
      />
    </ListWorkspace>
  );
}

interface AdminCorrection extends MyCorrection {
  product: Product;
  org: { id: string; name: string; kind: string };
}

/** 운영자: 검토 대기 정정 요청. 요청 값을 다듬어 반영하거나, 이유를 적어 반려한다 */
export function AdminProductCorrections() {
  // 상태 거르기는 주소(?corrections.status=)에 남는다
  const [lq, setLq] = useListQuery('corrections', { status: 'pending' });
  const status = lq.status as MyCorrection['status'];
  const setStatus = (s: MyCorrection['status']) => setLq({ status: s });
  const list = useLoad(() => api<AdminCorrection[]>(`/api/admin/product-corrections?status=${status}`), [status]);
  const [edit, setEdit] = useState<Record<string, Fields>>({});
  const action = useAction();
  const resolve = (c: AdminCorrection, decision: 'apply' | 'reject') =>
    action.run(async () => {
      const resolution = await promptDialog(decision === 'apply' ? '반영할까요? 모든 매장·공급자에게 바로 보입니다.' : '반려 이유를 적어 주세요. 요청한 사업체에 그대로 보입니다.', {
        label: decision === 'apply' ? '답변(선택)' : '반려 이유',
        required: decision === 'reject',
        minLength: decision === 'reject' ? 2 : 0,
        maxLength: 300,
        confirmLabel: decision === 'apply' ? '반영' : '반려',
        danger: decision === 'reject',
      });
      if (resolution === null) return;
      await api(`/api/admin/product-corrections/${c.id}/resolve`, {
        method: 'POST',
        body: { decision, ...(decision === 'apply' ? { fields: edit[c.id] ?? c.fields } : {}), ...(resolution ? { resolution } : {}) },
      });
      await list.reload();
    });
  const page = usePage(list.data, status);
  return (
    <ListWorkspace
      title="공통 상품 정정 요청"
      filters={
        <select aria-label="정정 요청 상태" value={status} onChange={(e) => setStatus(e.target.value as MyCorrection['status'])}>
          <option value="pending">검토 대기</option>
          <option value="applied">반영</option>
          <option value="rejected">반려</option>
        </select>
      }
      {...listState(list)}
      isEmpty={list.data?.length === 0}
      filterActive={status !== 'pending'}
      emptyMessage="검토할 정정 요청이 없습니다."
      noResultsMessage="해당 요청이 없습니다."
      pagination={page.pagination}
    >
      <p className="muted small">매장·공급자가 보낸 공통 상품 정보 정정 요청입니다. 반영하면 ‘공통 상품 고치기’와 같이 감사 기록에 앞뒤가 남고, 요청한 사업체에 알림이 갑니다.</p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="공통 상품 정정 요청"
        rows={page.rows}
        rowKey={(c) => c.id}
        columns={[
          {
            key: 'name',
            header: '상품',
            cell: (c) => (
              <>
                <strong>{c.product.name}</strong> <span className="mono muted">{c.product.barcode ?? ''}</span>
              </>
            ),
            sort: (c) => c.product.name,
          },
          { key: 'org', header: '요청 사업체·이유', className: 'wrap', cell: (c) => `${c.org.name} · ${c.note}` },
          { key: 'status', header: '상태', cell: (c) => <Badge tone={statusBadge[c.status][1]}>{statusBadge[c.status][0]}</Badge> },
          { key: 'date', header: '요청일', cell: (c) => formatDate(c.createdAt), sort: (c) => c.createdAt },
        ]}
        menu={(c) => ({
          name: `${c.product.name} 정정 요청`,
          actions: [{ label: '반려', danger: true, hidden: c.status !== 'pending', onClick: () => resolve(c, 'reject') }],
          inline: { label: '반영', hidden: c.status !== 'pending', onClick: () => resolve(c, 'apply') },
        })}
        expand={(c) => {
          const f = edit[c.id] ?? c.fields;
          const keys = KEYS.filter((k) => c.fields[k] !== undefined);
          return (
            <div className="stack">
              <DataTable
                caption={`${c.product.name} 정정 항목`}
                rows={keys}
                rowKey={(k) => k}
                columns={[
                  { key: 'field', header: '항목', cell: (k) => FIELD_LABEL[k] },
                  { key: 'now', header: '지금', cell: (k) => show(k, c.product[k] as string | null) },
                  { key: 'req', header: '요청', cell: (k) => show(k, c.fields[k]) },
                  ...(c.status === 'pending'
                    ? [
                        {
                          key: 'apply',
                          header: '반영할 값',
                          cell: (k: (typeof keys)[number]) =>
                            k === 'category' || k === 'taxType' ? (
                              show(k, f[k])
                            ) : (
                              <input
                                aria-label={`${c.product.name} ${FIELD_LABEL[k]} 반영할 값`}
                                value={(f[k] as string | undefined) ?? ''}
                                onChange={(e) => setEdit({ ...edit, [c.id]: { ...f, [k]: e.target.value } })}
                              />
                            ),
                        },
                      ]
                    : []),
                ]}
              />
              {c.status !== 'pending' && c.resolution && <p className="small muted">답변: {c.resolution}</p>}
            </div>
          );
        }}
      />
    </ListWorkspace>
  );
}
