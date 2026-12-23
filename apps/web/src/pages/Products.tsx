import { useState } from "react";
import { api, ApiFailure, downloadFile, type MembershipView, type Product } from "../api";
import {
  Badge,
  DataTable,
  ErrorNote,
  ListWorkspace,
  Section,
  formatWon,
  listState,
  useAction,
  useLoad,
  usePage,
  useListSelection,
} from '../ui';
import { ProductInfoView, type ProductInfoData } from "./ProductInfo";
import { ProductGuideEditor } from "./ProductGuide";
import { CorrectionForm, MyCorrections } from "./ProductCorrection";

/** 서버가 한 번에 돌려주는 취급상품 최대 개수(catalog.ts LISTING_LIMIT) */
const LISTING_LIMIT = 3000;
/** 가격표 한 번에 인쇄할 수 있는 최대 개수(content.ts /api/org/listings/tags) */
const TAGS_MAX = 120;

interface Listing {
  id: string;
  priceWon: number | null;
  product: Product;
}

/** 공통 상품 검수 상태 표시(공급 상품 목록 SupplierImport 도 같이 쓴다) */
export const productStatus: Record<
  Product["status"],
  [string, "ok" | "warn" | "bad"]
> = {
  verified: ["검수 완료", "ok"],
  unverified: ["검수 대기", "warn"],
  rejected: ["반려", "bad"],
};

/**
 * 매장: 공통 상품 DB 검색 → 취급상품 등록, 없는 상품은 등록 요청.
 * 공급자: 상품 등록 요청과 검색.
 * 상품명이 비슷하다고 자동 연결하지 않고 사용자가 고른다 (IR 3장).
 */
export function Products({ m }: { m: MembershipView }) {
  const isStore = m.kind === "store";
  const canWrite = m.role !== "staff";
  const listings = useLoad(
    () =>
      isStore
        ? api<Listing[]>("/api/org/listings", { org: m.orgId })
        : Promise.resolve([] as Listing[]),
    [m.orgId, isStore],
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [openInfo, setOpenInfo] = useState<{
    id: string;
    info: ProductInfoData | null;
  } | null>(null);
  const action = useAction();
  const [openGuide, setOpenGuide] = useState<string | null>(null);
  // 공통 상품 정보 정정 요청 양식을 연 상품(목록 줄 키: 'l:'취급상품 / 'r:'찾기 결과)
  const [openFix, setOpenFix] = useState<string | null>(null);
  const [fixVersion, setFixVersion] = useState(0);
  const fixDone = () => {
    setOpenFix(null);
    setFixVersion((v) => v + 1);
  };
  // 가격표 여러 장 인쇄용으로 고른 취급상품
  const listingPage = usePage(listings.data, m.orgId);
  const { selected: picked, onChange: setPicked } = useListSelection([m.orgId, m.role, listingPage.rows.map((l) => l.id)]);
  // 찾기 결과는 서버가 이름순 50개씩 준다. 50개가 꽉 차면 ‘더 보기’로 다음 50개를 이어 붙인다(같은 조건·같은 권한 범위)
  const SEARCH_PAGE = 50;
  const [searched, setSearched] = useState("");
  const [resultsFull, setResultsFull] = useState(false);
  // 새로 찾을 때마다 1쪽부터(더 보기로 이어 붙일 때는 보던 쪽 유지)
  const [searchSeq, setSearchSeq] = useState(0);
  const resultPage = usePage(results, `${m.orgId}:${searchSeq}`);
  const tagUrl = (size: "small" | "large") =>
    `/api/org/listings/tags?org=${m.orgId}&size=${size}&ids=${[...picked].slice(0, TAGS_MAX).join(",")}`;
  const listedIds = new Set(listings.data?.map((l) => l.product.id));

  const search = () =>
    action.run(async () => {
      const q = query.trim();
      const param = /^[0-9]{8,14}$/.test(q)
        ? `barcode=${q}`
        : `q=${encodeURIComponent(q)}`;
      const rows = await api<Product[]>(`/api/products?${param}`, { org: m.orgId });
      setSearched(param);
      setSearchSeq((n) => n + 1);
      setResults(rows);
      setResultsFull(rows.length === SEARCH_PAGE);
    });
  const searchMore = () =>
    action.run(async () => {
      const prev = results ?? [];
      const rows = await api<Product[]>(`/api/products?${searched}&offset=${prev.length}`, { org: m.orgId });
      // 그사이 새 상품이 끼어 앞 결과와 겹치면 한 번만 보인다
      const seen = new Set(prev.map((p) => p.id));
      setResults([...prev, ...rows.filter((p) => !seen.has(p.id))]);
      setResultsFull(rows.length === SEARCH_PAGE);
    });

  const addListing = (p: Product) =>
    action.run(async () => {
      const raw = prices[p.id]?.replace(/[^0-9]/g, "");
      await api("/api/org/listings", {
        method: "POST",
        org: m.orgId,
        body: { productId: p.id, ...(raw ? { priceWon: Number(raw) } : {}) },
      });
      await listings.reload();
    });

  return (
    <div className="stack">
      {isStore && (
        <ListWorkspace
          title="취급상품"
          aside={`${listings.data?.length ?? 0}개`}
          actions={
            <button
              className="btn btn-sm"
              onClick={() =>
                action.run(() =>
                  downloadFile("/api/org/listings/export", m.orgId, "취급상품.csv"),
                )
              }
            >
              내려받기(CSV)
            </button>
          }
          selection={{
            count: picked.size,
            onClear: () => setPicked(new Set()),
            actions: (
              <>
                {picked.size > TAGS_MAX && (
                  <span className="muted small">가격표는 한 번에 {TAGS_MAX}개까지 — 앞 {TAGS_MAX}개만 인쇄됩니다</span>
                )}
                <a className="btn btn-sm" href={tagUrl("small")} target="_blank" rel="noopener">
                  가격표 인쇄(작게, A4 24장)
                </a>
                <a className="btn btn-sm" href={tagUrl("large")} target="_blank" rel="noopener">
                  가격표 인쇄(크게, A4 8장)
                </a>
              </>
            ),
          }}
          {...listState(listings)}
          isEmpty={listings.data?.length === 0}
          emptyMessage="아직 취급상품이 없습니다. 아래에서 상품을 찾아 추가하세요."
          pagination={listingPage.pagination}
        >
          {(listings.data?.length ?? 0) >= LISTING_LIMIT && (
            <p className="note note-warn small" role="status">
              취급상품이 많아 이름순 앞 {LISTING_LIMIT.toLocaleString("ko-KR")}개만 보입니다. 나머지는 아래 상품 찾기로 확인하세요.
            </p>
          )}
          <DataTable
            caption="취급상품"
            rows={listingPage.rows}
            rowKey={(l) => l.id}
            select={{
              selected: picked,
              onChange: setPicked,
              label: (id) => `${listings.data?.find((l) => l.id === id)?.product.name ?? ""} 고르기`,
            }}
            columns={[
              {
                key: "name",
                header: "상품",
                cell: (l) => (
                  <>
                    {l.product.name}
                    {l.product.spec && <span className="muted"> · {l.product.spec}</span>}
                    {l.product.brand && <span className="muted"> · {l.product.brand}</span>}
                  </>
                ),
                sort: (l) => l.product.name,
              },
              { key: "barcode", header: "바코드", className: "mono", cell: (l) => l.product.barcode ?? "—" },
              {
                key: "price",
                header: "판매가",
                num: true,
                cell: (l) =>
                  canWrite ? (
                    <PriceCell m={m} listing={l} onSaved={() => void listings.reload()} />
                  ) : (
                    formatWon(l.priceWon)
                  ),
                sort: (l) => l.priceWon,
              },
              {
                key: "status",
                header: "상태",
                cell: (l) => <Badge tone={productStatus[l.product.status][1]}>{productStatus[l.product.status][0]}</Badge>,
              },
            ]}
            menu={(l) => ({
              name: l.product.name,
              actions: [
                {
                  label: "AI 자료",
                  onClick: () =>
                    openInfo?.id === l.product.id
                      ? setOpenInfo(null)
                      : void action.run(async () => {
                          const p = await api<{ info: ProductInfoData | null }>(`/api/products/${l.product.id}`, { org: m.orgId });
                          setOpenInfo({ id: l.product.id, info: p.info });
                        }),
                },
                { label: "안내·영상", onClick: () => setOpenGuide(openGuide === l.product.id ? null : l.product.id) },
                { label: "정보 정정", onClick: () => setOpenFix(openFix === `l:${l.id}` ? null : `l:${l.id}`) },
                {
                  label: "취급 중지",
                  danger: true,
                  hidden: !canWrite,
                  confirm: `「${l.product.name}」을 취급상품에서 뺄까요? 지난 발주·거래장·콘텐츠는 그대로 남고, 이 상품의 QR 안내는 더 열리지 않습니다.`,
                  onClick: () =>
                    void action.run(async () => {
                      await api(`/api/org/listings/${l.id}`, { method: "DELETE", org: m.orgId });
                      await listings.reload();
                    }),
                },
              ],
            })}
            expand={(l) => {
              const parts = [
                openFix === `l:${l.id}` && <CorrectionForm key="fix" m={m} product={l.product} onDone={fixDone} />,
                openGuide === l.product.id && <ProductGuideEditor key="guide" m={m} productId={l.product.id} />,
                openInfo?.id === l.product.id &&
                  (openInfo.info ? (
                    <ProductInfoView key="info" info={openInfo.info} />
                  ) : (
                    <span key="info" className="muted">
                      아직 승인된 AI 자료가 없습니다. "엑셀로 추가" 화면에서 조사 요청문을 내려받아 외부 AI 로 조사한 뒤 올릴 수 있습니다.
                    </span>
                  )),
              ].filter(Boolean);
              return parts.length ? <div className="stack">{parts}</div> : null;
            }}
          />
        </ListWorkspace>
      )}

      <ListWorkspace
        title="상품 찾기"
        filters={
          <form
            className="form-inline"
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
          >
            <input
              aria-label="상품명 또는 바코드"
              placeholder="상품명 또는 바코드"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              required
            />
            <button className="btn" disabled={action.busy}>
              검색
            </button>
          </form>
        }
        isEmpty={results?.length === 0}
        filterActive
        noResultsMessage="찾는 상품이 없습니다. 아래에서 새 상품을 등록 요청할 수 있습니다."
        pagination={
          <>
            {resultPage.pagination}
            {resultsFull && (results?.length ?? 0) <= 5000 && (
              <button className="btn btn-sm" disabled={action.busy} onClick={() => void searchMore()}>
                찾기 결과 더 보기
              </button>
            )}
          </>
        }
      >
        <DataTable
          caption="상품 찾기 결과"
          rows={resultPage.rows}
          rowKey={(p) => p.id}
          columns={[
            {
              key: "name",
              header: "상품",
              cell: (p) => (
                <>
                  {p.name}
                  {p.brand && <span className="muted"> · {p.brand}</span>}
                </>
              ),
            },
            { key: "barcode", header: "바코드", className: "mono", cell: (p) => p.barcode ?? "—" },
            ...(isStore && canWrite
              ? [
                  {
                    key: "price",
                    header: "판매가",
                    cell: (p: Product) =>
                      listedIds.has(p.id) ? (
                        <span className="muted">취급 중</span>
                      ) : (
                        <input
                          aria-label="판매가(선택)"
                          className="input-sm"
                          inputMode="numeric"
                          placeholder="판매가(선택)"
                          value={prices[p.id] ?? ""}
                          onChange={(e) => setPrices({ ...prices, [p.id]: e.target.value })}
                        />
                      ),
                  },
                ]
              : []),
            {
              key: "status",
              header: "상태",
              cell: (p) => <Badge tone={productStatus[p.status][1]}>{productStatus[p.status][0]}</Badge>,
            },
          ]}
          menu={(p) => ({
            name: p.name,
            actions: [{ label: "정보 정정", hidden: p.status === "rejected", onClick: () => setOpenFix(openFix === `r:${p.id}` ? null : `r:${p.id}`) }],
            inline: { label: "취급 추가", hidden: !isStore || !canWrite || listedIds.has(p.id), onClick: () => void addListing(p) },
          })}
          expand={(p) => (openFix === `r:${p.id}` ? <CorrectionForm m={m} product={p} onDone={fixDone} /> : null)}
        />
      </ListWorkspace>
      <ErrorNote error={action.error} />

      <MyCorrections m={m} version={fixVersion} />

      {canWrite && <SubmitProduct m={m} onSubmitted={(p) => setResults([p])} />}
    </div>
  );
}

function SubmitProduct({
  m,
  onSubmitted,
}: {
  m: MembershipView;
  onSubmitted: (p: Product) => void;
}) {
  const action = useAction();
  const [form, setForm] = useState({ name: "", barcode: "", brand: "" });
  const dup =
    action.error instanceof ApiFailure &&
    action.error.code === "PRODUCT_EXISTS";

  return (
    <Section title="새 상품 등록 요청">
      <p className="muted">
        공통 상품 DB에 없는 상품을 등록합니다. 운영자 검수 전까지는 우리
        사업체에서만 보입니다.
      </p>
      <form
        className="form grid-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(async () => {
            const p = await api<Product>("/api/org/products", {
              method: "POST",
              org: m.orgId,
              body: {
                name: form.name,
                ...(form.barcode ? { barcode: form.barcode } : {}),
                ...(form.brand ? { brand: form.brand } : {}),
              },
            });
            onSubmitted(p);
          });
          if (ok) setForm({ name: "", barcode: "", brand: "" });
        }}
      >
        <label>
          상품명
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
            maxLength={120}
          />
        </label>
        <label>
          바코드
          <input
            value={form.barcode}
            onChange={(e) => setForm({ ...form, barcode: e.target.value })}
            inputMode="numeric"
            pattern="[0-9]{8,14}"
            title="숫자 8~14자리"
          />
        </label>
        <label>
          브랜드
          <input
            value={form.brand}
            onChange={(e) => setForm({ ...form, brand: e.target.value })}
            maxLength={120}
          />
        </label>
        <div className="span-3">
          <ErrorNote error={action.error} />
          {dup && (
            <p className="muted">
              위 "상품 찾기"에서 바코드로 검색하면 기존 상품을 바로 취급 추가할
              수 있습니다.
            </p>
          )}
          <button className="btn btn-primary" disabled={action.busy}>
            등록 요청
          </button>
        </div>
      </form>
    </Section>
  );
}

/** 판매가 고치기·비우기(취급상품 표 안에서) */
function PriceCell({
  m,
  listing,
  onSaved,
}: {
  m: MembershipView;
  listing: Listing;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const save = useAction();
  if (!editing)
    return (
      <span className="price-cell">
        {formatWon(listing.priceWon)}{" "}
        <button
          className="btn btn-sm btn-link"
          aria-label={`${listing.product.name} 판매가 고치기`}
          onClick={() => {
            setValue(listing.priceWon == null ? "" : String(listing.priceWon));
            setEditing(true);
          }}
        >
          고치기
        </button>
      </span>
    );
  return (
    <form
      className="form-inline price-edit"
      onSubmit={(e) => {
        e.preventDefault();
        const t = value.replace(/[,\s원]/g, "");
        const priceWon = t === "" ? null : Number(t);
        if (priceWon != null && (!Number.isInteger(priceWon) || priceWon < 0)) {
          save.run(async () => {
            throw new Error("판매가는 0 이상의 정수(원)로 적어 주세요.");
          });
          return;
        }
        void save
          .run(() =>
            api(`/api/org/listings/${listing.id}`, {
              method: "POST",
              body: { priceWon },
              org: m.orgId,
            }),
          )
          .then((ok) => {
            if (ok) {
              setEditing(false);
              onSaved();
            }
          });
      }}
    >
      <input
        inputMode="numeric"
        aria-label={`${listing.product.name} 판매가(원), 비우면 판매가 없음`}
        placeholder="비우면 없음"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
      />
      <button className="btn btn-sm" disabled={save.busy}>
        저장
      </button>
      <button
        type="button"
        className="btn btn-sm btn-link"
        onClick={() => setEditing(false)}
      >
        취소
      </button>
      <ErrorNote error={save.error} />
    </form>
  );
}
