import { productCategories, productCategoryLabel, taxTypeLabel, taxTypes } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, type Product } from '../api';
import { Badge, ErrorNote, Section, useAction } from '../ui';

const statusLabel: Record<Product['status'], [string, 'ok' | 'warn' | 'bad']> = {
  verified: ['검수 완료', 'ok'],
  unverified: ['검수 대기', 'warn'],
  rejected: ['반려', 'bad'],
};

/** 운영자: 공통 상품 고치기(이름·브랜드·바코드·분류·규격·과세, 사유 필수)와 반려 되돌리기 */
export function AdminProductEdit() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Product['status']>('verified');
  const [found, setFound] = useState<Product[] | null>(null);
  const [target, setTarget] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: '', brand: '', barcode: '', category: '', spec: '', taxType: '', reason: '' });
  const [done, setDone] = useState<string | null>(null);
  const action = useAction();
  const pick = (p: Product) => {
    setTarget(p);
    setDone(null);
    setForm({
      name: p.name,
      brand: p.brand ?? '',
      barcode: p.barcode ?? '',
      category: p.category ?? '',
      spec: p.spec ?? '',
      taxType: p.taxType ?? '',
      reason: '',
    });
  };
  const search = () =>
    action.run(async () => {
      setFound(await api<Product[]>(`/api/admin/products?status=${status}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`));
    });
  return (
    <Section title="공통 상품 고치기">
      <p className="muted small">상품명·브랜드·바코드 오타와 분류·규격·과세 구분을 고칩니다. 모든 매장·공급자에게 같이 보이므로 사유를 남기고, 고친 앞뒤는 감사 기록에 남습니다.</p>
      <form
        className="form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <select aria-label="상품 상태" value={status} onChange={(e) => setStatus(e.target.value as Product['status'])}>
          <option value="verified">검수 완료</option>
          <option value="unverified">검수 대기</option>
          <option value="rejected">반려</option>
        </select>
        <input aria-label="상품명 또는 바코드" placeholder="상품명 또는 바코드" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-sm" disabled={action.busy}>
          찾기
        </button>
      </form>
      {found?.length === 0 && <span className="muted small">찾는 상품이 없습니다.</span>}
      {found && found.length > 0 && (
        <ul className="pick">
          {found.slice(0, 20).map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => pick(p)}>
                {p.name} <span className="mono muted">{p.barcode ?? ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {target && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              const body: Record<string, unknown> = { reason: form.reason };
              if (form.name !== target.name) body.name = form.name;
              if (form.brand !== (target.brand ?? '')) body.brand = form.brand || null;
              if (form.barcode !== (target.barcode ?? '')) body.barcode = form.barcode || null;
              if (form.category !== (target.category ?? '')) body.category = form.category || null;
              if (form.spec !== (target.spec ?? '')) body.spec = form.spec || null;
              if (form.taxType !== (target.taxType ?? '')) body.taxType = form.taxType || null;
              const next = await api<Product>(`/api/admin/products/${target.id}`, { method: 'POST', body });
              setTarget(next);
              setDone('고쳤습니다.');
            });
          }}
        >
          <div>
            <Badge tone={statusLabel[target.status][1]}>{statusLabel[target.status][0]}</Badge>{' '}
            {target.status === 'rejected' && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => {
                    setTarget(await api<Product>(`/api/admin/products/${target.id}/reopen`, { method: 'POST' }));
                    setDone('검수 대기로 되돌렸습니다.');
                  })
                }
              >
                검수 대기로 되돌리기
              </button>
            )}
          </div>
          <label>
            상품명
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={200} />
          </label>
          <label>
            브랜드
            <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} maxLength={100} />
          </label>
          <label>
            바코드
            <input value={form.barcode} inputMode="numeric" onChange={(e) => setForm({ ...form, barcode: e.target.value })} maxLength={14} />
          </label>
          <label>
            분류
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="">없음</option>
              {productCategories.map((c) => (
                <option key={c} value={c}>
                  {productCategoryLabel[c]}
                </option>
              ))}
            </select>
          </label>
          <label>
            규격
            <input value={form.spec} placeholder="예: 500ml, 30정, 1kg×10" onChange={(e) => setForm({ ...form, spec: e.target.value })} maxLength={60} />
          </label>
          <label>
            과세 구분
            <select value={form.taxType} onChange={(e) => setForm({ ...form, taxType: e.target.value })}>
              <option value="">모름</option>
              {taxTypes.map((t) => (
                <option key={t} value={t}>
                  {taxTypeLabel[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            고치는 사유(필수)
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required minLength={2} maxLength={300} />
          </label>
          <div className="row-actions">
            <button className="btn btn-primary" disabled={action.busy}>
              저장
            </button>
            {done && (
              <span className="muted small" role="status">
                {done}
              </span>
            )}
          </div>
        </form>
      )}
      <ErrorNote error={action.error} />
    </Section>
  );
}
