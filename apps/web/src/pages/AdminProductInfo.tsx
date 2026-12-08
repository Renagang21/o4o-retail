import { useState } from "react";
import { api, type Product } from "../api";
import {
  Empty,
  ErrorNote,
  Section,
  formatDate,
  useAction,
  useLoad,
} from "../ui";
import { ProductInfoView, type ProductInfoData } from "./ProductInfo";

interface Submission {
  id: string;
  name: string;
  barcode: string | null;
  channel: string;
  payload: ProductInfoData;
  createdAt: string;
  suggested: {
    id: string;
    name: string;
    barcode: string | null;
    hasInfo: boolean;
  } | null;
}

/**
 * 운영자: 매장·외부 AI 가 올린 상품 AI 자료 검토.
 * 근거 주소를 열어 확인한 뒤, 반영할 검수 완료 상품을 정해 승인한다. 같은 바코드 상품을 후보로 제시만 한다.
 */
export function AdminProductInfo() {
  const list = useLoad(
    () => api<Submission[]>("/api/admin/product-info?status=pending"),
    [],
  );
  return (
    <Section
      title="상품 AI 자료 검토"
      aside={<span className="muted">{list.data?.length ?? 0}건</span>}
    >
      <ErrorNote error={list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>검토할 AI 자료가 없습니다.</Empty>}
      <div className="stack">
        {list.data?.map((s) => (
          <ReviewCard key={s.id} s={s} onDone={() => void list.reload()} />
        ))}
      </div>
    </Section>
  );
}

function ReviewCard({ s, onDone }: { s: Submission; onDone: () => void }) {
  const [target, setTarget] = useState<{
    id: string;
    name: string;
    barcode: string | null;
  } | null>(s.suggested);
  const [q, setQ] = useState(s.barcode ?? s.name);
  const [found, setFound] = useState<Product[] | null>(null);
  const [reason, setReason] = useState("");
  const action = useAction();

  const review = (body: object) =>
    action.run(async () => {
      await api(`/api/admin/product-info/${s.id}/review`, {
        method: "POST",
        body,
      });
      onDone();
    });

  return (
    <article className="review">
      <header className="card-head">
        <h3>
          {s.name}{" "}
          {s.barcode && <span className="mono muted">{s.barcode}</span>}
        </h3>
        <span className="small muted">
          {s.channel.startsWith("mcp:") ? "외부 AI 연결" : "화면"} ·{" "}
          {formatDate(s.createdAt)}
        </span>
      </header>
      <ProductInfoView info={s.payload} />
      <div className="review-target">
        <strong>반영할 상품</strong>
        {target ? (
          <span>
            {target.name}{" "}
            <span className="mono muted">
              {target.barcode ?? "바코드 없음"}
            </span>
            {s.suggested?.id === target.id && s.suggested.hasInfo && (
              <span className="text-warn"> · 기존 자료를 바꿉니다</span>
            )}
          </span>
        ) : (
          <span className="muted">아직 정하지 않았습니다</span>
        )}
        <form
          className="form-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () =>
              setFound(
                await api<Product[]>(
                  `/api/admin/products?status=verified&q=${encodeURIComponent(q)}`,
                ),
              ),
            );
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="검수 상품 찾기"
            placeholder="상품명 또는 바코드"
          />
          <button className="btn btn-sm">검수 상품 찾기</button>
        </form>
        {found?.length === 0 && (
          <span className="muted small">찾는 검수 완료 상품이 없습니다.</span>
        )}
        {found && found.length > 0 && (
          <ul className="pick">
            {found.slice(0, 10).map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => setTarget(p)}>
                  {p.name} <span className="mono muted">{p.barcode ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ErrorNote error={action.error} />
      <div className="row-actions">
        <button
          className="btn btn-primary"
          disabled={action.busy || !target}
          onClick={() => review({ decision: "approve", productId: target!.id })}
        >
          근거 확인 후 승인
        </button>
        <input
          className="input-sm grow"
          placeholder="반려 사유"
          aria-label="반려 사유"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
        />
        <button
          className="btn"
          disabled={action.busy || !reason.trim()}
          onClick={() => review({ decision: "reject", reason })}
        >
          반려
        </button>
      </div>
    </article>
  );
}
