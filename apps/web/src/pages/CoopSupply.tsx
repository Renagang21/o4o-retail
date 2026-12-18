import {
  coopIndustries,
  coopIndustryLabel,
  koreanRegions,
  supplyProposalStatusLabel,
  type CoopIndustry,
  type SupplyProposalStatus,
  type CoopOrderSummaryBy,
} from "@o4o-retail/shared";
import { useRef, useState } from "react";
import { api, downloadFile, type MembershipView } from "../api";
import {
  Badge,
  DataTable,
  Empty,
  ErrorNote,
  ListWorkspace,
  Pagination,
  Section,
  listState,
  type RowAction,
  usePage,
  confirmDialog,
  promptDialog,
  formatDate,
  formatWon,
  useAction,
  useLoad,
  useListQuery,
} from "../ui";

/*
 * 조합 공급 조건 (약국 공급 제안·운영자 승인 설계 계승).
 * 공급자: 조합 검색(이름·업종·지역, 서버 나눔) → 여러 조합 고르기(쪽·검색이 바뀌어도 유지) → 상품·가격·조건 한 번 입력
 *        → 조합별로 다르게 줄 조건만 고쳐 → 확인 → 한 번에 등록. 결과와 상태는 조합마다 따로.
 * 조합 운영진: 자기 조합 앞 제안만 승인·반려·종료.
 */

export interface CoopCard {
  id: string;
  name: string;
  slug: string;
  intro: string;
  industry: CoopIndustry;
  region: string;
  version: number;
  memberCount: number;
  pendingProposalId: string | null;
  approvedProposalId: string | null;
}
interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}
interface Terms {
  minOrderWon: number;
  shippingFeeWon: number;
  freeShippingOverWon: number | null;
}
interface Proposal extends Terms {
  id: string;
  batchId: string;
  status: SupplyProposalStatus;
  supplier: { id: string; name: string };
  cooperative: { id: string; name: string };
  note: string;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  endedAt: string | null;
  kind: "regular" | "event";
  eventStartsOn: string | null;
  eventEndsOn: string | null;
  items: {
    offerId: string;
    name: string;
    supplyPriceWon: number;
    unitPriceWon: number;
    totalLimit: number | null;
    perStoreLimit: number | null;
    perOrderLimit: number | null;
    orderedQty: number;
  }[];
}
interface Offer {
  id: string;
  supplyPriceWon: number;
  active: boolean;
  product: { id: string; name: string; status: string };
}
interface BulkResult {
  batchId: string;
  sent: number;
  failed: number;
  results: {
    cooperativeOrgId: string;
    name: string | null;
    ok: boolean;
    duplicate?: boolean;
    status?: string;
    error?: { message: string; nextAction?: string };
  }[];
}

export const proposalTone = (s: SupplyProposalStatus) =>
  s === "approved"
    ? "ok"
    : s === "pending"
      ? "warn"
      : s === "rejected"
        ? "bad"
        : "neutral";

const num = (v: string) =>
  v.trim() === "" ? null : Math.max(0, Math.round(Number(v)));
const termsText = (t: Terms) =>
  [
    `최소 주문 ${formatWon(t.minOrderWon)}`,
    `배송비 ${formatWon(t.shippingFeeWon)}`,
    t.freeShippingOverWon != null
      ? `${formatWon(t.freeShippingOverWon)} 이상 무료`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** 조합 검색 + 여러 곳 고르기. 고른 조합은 검색어·쪽이 바뀌어도 남는다 */
export function CoopPicker({
  m,
  endpoint,
  selected,
  onChange,
  disabledReason,
  onOpen,
}: {
  m: MembershipView;
  endpoint: string;
  selected: Map<string, CoopCard>;
  onChange: (next: Map<string, CoopCard>) => void;
  disabledReason?: (c: CoopCard) => string | null;
  /** 고르기 대신 한 곳씩 열어 보는 방식(매장 가입) */
  onOpen?: (c: CoopCard) => void;
}) {
  // 조합 찾기 조건은 주소(?coops.q=·industry=·region=)에 남는다
  const [query, setQueryLq] = useListQuery("coops", { q: "", industry: "", region: "" });
  const setQuery = (v: { q: string; industry: string; region: string }) => setQueryLq(v);
  const [draft, setDraft] = useState(query);
  const [page, setPage] = useState(1);
  const size = 20;
  const list = useLoad(() => {
    const p = new URLSearchParams({ page: String(page), size: String(size) });
    if (query.q) p.set("q", query.q);
    if (query.industry) p.set("industry", query.industry);
    if (query.region) p.set("region", query.region);
    return api<Page<CoopCard>>(`${endpoint}?${p}`, { org: m.orgId });
  }, [m.orgId, endpoint, query.q, query.industry, query.region, page]);
  const filterActive = !!(query.q || query.industry || query.region);
  return (
    <ListWorkspace
      filters={
        <form
          className="form-inline"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery({ ...draft, q: draft.q.trim() });
          }}
        >
          <input
            placeholder="조합 이름·소개"
            value={draft.q}
            maxLength={60}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
            aria-label="조합 검색어"
          />
          <select value={draft.industry} onChange={(e) => setDraft({ ...draft, industry: e.target.value })} aria-label="업종">
            <option value="">전체 업종</option>
            {coopIndustries.map((i) => (
              <option key={i} value={i}>
                {coopIndustryLabel[i]}
              </option>
            ))}
          </select>
          <select value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.target.value })} aria-label="지역">
            <option value="">전체 지역</option>
            {koreanRegions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button className="btn">찾기</button>
        </form>
      }
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      filterActive={filterActive}
      emptyMessage="등록된 협동조합이 없습니다."
      noResultsMessage="조건에 맞는 협동조합이 없습니다."
      aside={list.data ? `${list.data.total}곳 · ${page}/${Math.max(1, Math.ceil(list.data.total / size))}쪽` : undefined}
      pagination={<Pagination page={page} total={list.data?.total ?? 0} size={size} onChange={setPage} />}
    >
      <DataTable
        caption="협동조합 목록"
        rows={list.data?.items ?? []}
        rowKey={(c) => c.id}
        rowClassName={(c) => (disabledReason?.(c) ? "is-dim" : undefined)}
        select={
          onOpen
            ? undefined
            : {
                selected: new Set(selected.keys()),
                // 고를 수 없는 조합(이미 제안 중 등)은 고르기에서 뺀다. 다른 쪽에서 고른 것은 그대로 둔다
                onChange: (next) => {
                  const items = new Map((list.data?.items ?? []).map((c) => [c.id, c]));
                  const out = new Map<string, CoopCard>();
                  for (const id of next) {
                    const c = items.get(id) ?? selected.get(id);
                    if (c && !disabledReason?.(c)) out.set(id, c);
                  }
                  onChange(out);
                },
                label: (id) => `${list.data?.items.find((c) => c.id === id)?.name ?? ""} 선택`,
                disabled: (id) => {
                  const c = list.data?.items.find((x) => x.id === id);
                  return !!(c && disabledReason?.(c));
                },
              }
        }
        columns={[
          {
            key: "name",
            header: "조합",
            cell: (c) => {
              const reason = disabledReason?.(c) ?? null;
              return (
                <>
                  {onOpen && !reason ? (
                    <button className="link" onClick={() => onOpen(c)} aria-label={`${c.name} 소개 보기`}>
                      <strong>{c.name}</strong>
                    </button>
                  ) : (
                    <strong>{c.name}</strong>
                  )}{" "}
                  {reason && <Badge tone="warn">{reason}</Badge>}
                  {c.approvedProposalId && !reason && <Badge tone="ok">조건 적용 중</Badge>}
                  <div className="muted small">{c.intro}</div>
                </>
              );
            },
          },
          { key: "where", header: "업종·지역", className: "small", cell: (c) => `${coopIndustryLabel[c.industry]} · ${c.region}` },
          { key: "members", header: "회원 매장", num: true, cell: (c) => c.memberCount },
        ]}
      />
    </ListWorkspace>
  );
}

function TermsInput({
  value,
  onChange,
  label,
}: {
  value: Record<keyof Terms, string>;
  onChange: (v: Record<keyof Terms, string>) => void;
  label: string;
}) {
  return (
    <div className="form-inline">
      <label>
        최소 주문(원){" "}
        <input
          className="input-sm num"
          type="number"
          min={0}
          value={value.minOrderWon}
          onChange={(e) => onChange({ ...value, minOrderWon: e.target.value })}
          aria-label={`${label} 최소 주문`}
        />
      </label>
      <label>
        배송비(원){" "}
        <input
          className="input-sm num"
          type="number"
          min={0}
          value={value.shippingFeeWon}
          onChange={(e) =>
            onChange({ ...value, shippingFeeWon: e.target.value })
          }
          aria-label={`${label} 배송비`}
        />
      </label>
      <label>
        무료 배송 기준(원){" "}
        <input
          className="input-sm num"
          type="number"
          min={0}
          placeholder="없음"
          value={value.freeShippingOverWon}
          onChange={(e) =>
            onChange({ ...value, freeShippingOverWon: e.target.value })
          }
          aria-label={`${label} 무료 배송 기준`}
        />
      </label>
    </div>
  );
}
const toTerms = (v: Record<keyof Terms, string>): Terms => ({
  minOrderWon: num(v.minOrderWon) ?? 0,
  shippingFeeWon: num(v.shippingFeeWon) ?? 0,
  freeShippingOverWon: num(v.freeShippingOverWon),
});
const emptyTerms = {
  minOrderWon: "0",
  shippingFeeWon: "0",
  freeShippingOverWon: "",
};

/** 공급자: 조합 공급 조건 제안 */
export function SupplierCoopProposals({ m }: { m: MembershipView }) {
  const canManage = m.role !== "staff";
  const [selected, setSelected] = useState<Map<string, CoopCard>>(new Map());
  const offers = useLoad(
    () => api<Offer[]>("/api/org/offers", { org: m.orgId }),
    [m.orgId],
  );
  const usable = (offers.data ?? []).filter(
    (o) => o.active && o.product.status === "verified",
  );
  const [prices, setPrices] = useState<Record<string, string>>({});
  /** 이벤트 공급(기간·수량 한도). 끄면 상시 조합가 */
  const [eventOn, setEventOn] = useState(false);
  const [eventDates, setEventDates] = useState({ startsOn: "", endsOn: "" });
  const [limits, setLimits] = useState<
    Record<string, { totalLimit: string; perStoreLimit: string; perOrderLimit: string }>
  >({});
  const [terms, setTerms] = useState(emptyTerms);
  const [note, setNote] = useState("");
  /** 조합별로 다르게 줄 조건·가격(없으면 공통) */
  const [custom, setCustom] = useState<
    Record<
      string,
      { terms: Record<keyof Terms, string>; prices: Record<string, string> }
    >
  >({});
  const [openCustom, setOpenCustom] = useState<string | null>(null);
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [result, setResult] = useState<BulkResult | null>(null);
  const requestKey = useRef<string>(crypto.randomUUID());
  const action = useAction();
  const mine = useLoad(
    () => api<Proposal[]>("/api/org/supply-proposals", { org: m.orgId }),
    [m.orgId],
  );
  const minePage = usePage(mine.data, m.orgId);

  const items = usable
    .filter(
      (o) => num(prices[o.id] ?? "") != null && num(prices[o.id] ?? "")! > 0,
    )
    .map((o) => {
      const l = eventOn ? limits[o.id] : undefined;
      return {
        offerId: o.id,
        unitPriceWon: num(prices[o.id]!)!,
        ...(l
          ? {
              totalLimit: num(l.totalLimit) ?? null,
              perStoreLimit: num(l.perStoreLimit) ?? null,
              perOrderLimit: num(l.perOrderLimit) ?? null,
            }
          : {}),
      };
    });
  const coops = [...selected.values()];
  type CoopEntry = {
    cooperativeOrgId: string;
    terms?: Terms;
    prices?: Record<string, number>;
  };
  const body = (): {
    requestKey: string;
    items: typeof items;
    terms: Terms;
    note: string;
    cooperatives: CoopEntry[];
    event?: { startsOn: string; endsOn: string };
  } => ({
    requestKey: requestKey.current,
    ...(eventOn ? { event: eventDates } : {}),
    items,
    terms: toTerms(terms),
    note,
    cooperatives: coops.map((c): CoopEntry => {
      const x = custom[c.id];
      if (!x) return { cooperativeOrgId: c.id };
      const p: Record<string, number> = {};
      for (const [k, raw] of Object.entries(x.prices)) {
        const n = num(raw);
        if (n && items.some((i) => i.offerId === k)) p[k] = n;
      }
      return {
        cooperativeOrgId: c.id,
        terms: toTerms(x.terms),
        ...(Object.keys(p).length ? { prices: p } : {}),
      };
    }),
  });

  const submit = () =>
    action.run(async () => {
      const r = await api<BulkResult>("/api/org/supply-proposals", {
        method: "POST",
        org: m.orgId,
        body: body(),
      });
      setResult(r);
      // 등록된 조합은 선택에서 뺀다. 실패한 조합만 남아 고쳐 다시 보낼 수 있다(새 요청)
      setSelected(
        new Map(
          coops
            .filter((c) =>
              r.results.some((x) => x.cooperativeOrgId === c.id && !x.ok),
            )
            .map((c) => [c.id, c]),
        ),
      );
      requestKey.current = crypto.randomUUID();
      setStep("edit");
      await mine.reload();
    });

  const end = (p: Proposal) =>
    action.run(async () => {
      const word = p.status === "pending" ? "철회" : "종료";
      if (
        !(await confirmDialog(
          `${p.cooperative.name} 앞 조합 공급 조건을 ${word}할까요?${p.status === "approved" ? " 이후 회원 매장 발주는 일반 공급가로 처리됩니다." : ""}`,
        ))
      )
        return;
      await api(
        `/api/org/supply-proposals/${p.id}/${p.status === "pending" ? "withdraw" : "end"}`,
        { method: "POST", org: m.orgId },
      );
      await mine.reload();
    });

  return (
    <div className="stack">
      {canManage && (
        <Section
          title="조합 공급 조건 제안"
          aside={
            <span className="muted">
              조합마다 따로 승인됩니다 · 대금은 당사자끼리 직접
            </span>
          }
        >
          {result && (
            <div className="note small" role="status">
              <strong>
                {result.sent}곳 등록
                {result.failed ? `, ${result.failed}곳 실패` : ""}
              </strong>
              <ul className="plain">
                {result.results.map((r) => (
                  <li key={r.cooperativeOrgId}>
                    {r.name ?? r.cooperativeOrgId} —{" "}
                    {r.ok ? (
                      <Badge tone="ok">
                        {r.duplicate ? "이미 등록됨" : "등록"}
                      </Badge>
                    ) : (
                      <Badge tone="bad">{r.error?.message}</Badge>
                    )}
                    {r.error?.nextAction && (
                      <span className="muted"> {r.error.nextAction}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {step === "edit" ? (
            <div className="stack">
              <h4>1. 제안할 협동조합 고르기</h4>
              <CoopPicker
                m={m}
                endpoint="/api/org/supply-proposals/cooperatives"
                selected={selected}
                onChange={setSelected}
                disabledReason={(c) =>
                  c.pendingProposalId ? "검토 대기 중" : null
                }
              />
              <div>
                <strong>고른 조합 {selected.size}곳</strong>
                {selected.size > 0 && (
                  <button
                    className="link"
                    onClick={() => setSelected(new Map())}
                  >
                    모두 빼기
                  </button>
                )}
                <ul className="plain chips">
                  {coops.map((c) => (
                    <li key={c.id}>
                      {c.name}
                      {custom[c.id] && <Badge tone="warn">별도 조건</Badge>}
                      <button
                        className="link"
                        onClick={() =>
                          setOpenCustom(openCustom === c.id ? null : c.id)
                        }
                      >
                        조건 따로
                      </button>
                      <button
                        className="link"
                        aria-label={`${c.name} 빼기`}
                        onClick={() => {
                          const next = new Map(selected);
                          next.delete(c.id);
                          setSelected(next);
                        }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <h4>2. 상품별 조합 공급가</h4>
              <label className="row">
                <input
                  type="checkbox"
                  checked={eventOn}
                  onChange={(e) => setEventOn(e.target.checked)}
                />{" "}
                이벤트 공급(기간과 수량을 정해 공동구매·행사로 공급)
              </label>
              {eventOn && (
                <div className="row">
                  <label>
                    시작{" "}
                    <input
                      type="date"
                      value={eventDates.startsOn}
                      onChange={(e) => setEventDates({ ...eventDates, startsOn: e.target.value })}
                      aria-label="이벤트 시작일"
                    />
                  </label>
                  <label>
                    끝{" "}
                    <input
                      type="date"
                      value={eventDates.endsOn}
                      onChange={(e) => setEventDates({ ...eventDates, endsOn: e.target.value })}
                      aria-label="이벤트 종료일"
                    />
                  </label>
                  <span className="muted small">
                    상시 조합가와 따로 적용됩니다. 수량 한도는 비우면 제한 없음.
                  </span>
                </div>
              )}
              <ErrorNote error={offers.error} loads={[offers]} />
              {usable.length === 0 && (
                <Empty>
                  판매 중인 검수 상품이 없습니다. ‘공급 상품’에서 먼저
                  등록하세요.
                </Empty>
              )}
              <DataTable
                caption="제안할 상품 가격"
                rows={usable}
                rowKey={(o) => o.id}
                columns={[
                  { key: "name", header: "상품", cell: (o) => o.product.name },
                  { key: "supply", header: "일반 공급가", num: true, cell: (o) => formatWon(o.supplyPriceWon) },
                  {
                    key: "price",
                    header: eventOn ? "이벤트 공급가" : "조합 공급가",
                    num: true,
                    cell: (o) => (
                      <input
                        className="input-sm num"
                        type="number"
                        min={1}
                        placeholder="빼기"
                        value={prices[o.id] ?? ""}
                        onChange={(e) => setPrices({ ...prices, [o.id]: e.target.value })}
                        aria-label={`${o.product.name} 조합 공급가`}
                      />
                    ),
                  },
                  ...(eventOn
                    ? (["totalLimit", "perStoreLimit", "perOrderLimit"] as const).map((k) => {
                        const name = k === "totalLimit" ? "전체" : k === "perStoreLimit" ? "매장당" : "1회";
                        return {
                          key: k,
                          header: `${name} 한도`,
                          num: true,
                          cell: (o: (typeof usable)[number]) => (
                            <input
                              className="input-sm num"
                              type="number"
                              min={1}
                              placeholder="제한 없음"
                              value={limits[o.id]?.[k] ?? ""}
                              onChange={(e) =>
                                setLimits({
                                  ...limits,
                                  [o.id]: {
                                    totalLimit: "",
                                    perStoreLimit: "",
                                    perOrderLimit: "",
                                    ...limits[o.id],
                                    [k]: e.target.value,
                                  },
                                })
                              }
                              aria-label={`${o.product.name} ${name} 한도`}
                            />
                          ),
                        };
                      })
                    : []),
                ]}
              />
              <h4>3. 공통 공급 조건</h4>
              <TermsInput value={terms} onChange={setTerms} label="공통" />
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="조합에 남길 말(선택)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-label="제안 메모"
              />
              {openCustom && selected.has(openCustom) && (
                <div className="card stack-sm">
                  <strong>
                    {selected.get(openCustom)!.name}에만 다르게 줄 조건
                  </strong>
                  <TermsInput
                    value={custom[openCustom]?.terms ?? terms}
                    onChange={(v) =>
                      setCustom({
                        ...custom,
                        [openCustom]: {
                          terms: v,
                          prices: custom[openCustom]?.prices ?? {},
                        },
                      })
                    }
                    label={selected.get(openCustom)!.name}
                  />
                  {items.map((i) => {
                    const o = usable.find((x) => x.id === i.offerId)!;
                    return (
                      <label key={i.offerId} className="form-inline small">
                        {o.product.name}
                        <input
                          className="input-sm num"
                          type="number"
                          min={1}
                          placeholder={String(i.unitPriceWon)}
                          value={custom[openCustom]?.prices[i.offerId] ?? ""}
                          onChange={(e) =>
                            setCustom({
                              ...custom,
                              [openCustom]: {
                                terms: custom[openCustom]?.terms ?? terms,
                                prices: {
                                  ...(custom[openCustom]?.prices ?? {}),
                                  [i.offerId]: e.target.value,
                                },
                              },
                            })
                          }
                          aria-label={`${selected.get(openCustom)!.name} ${o.product.name} 가격`}
                        />
                      </label>
                    );
                  })}
                  <div className="form-inline">
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        const { [openCustom]: _drop, ...rest } = custom;
                        setCustom(rest);
                      }}
                    >
                      공통 조건으로 되돌리기
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => setOpenCustom(null)}
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}
              <div>
                <button
                  className="btn btn-primary"
                  disabled={selected.size === 0 || items.length === 0}
                  onClick={() => setStep("confirm")}
                >
                  {selected.size}곳에 {items.length}개 상품 제안 확인
                </button>
              </div>
            </div>
          ) : (
            <div className="stack-sm">
              <p>
                아래 내용으로 조합마다 제안을 등록합니다. 조합마다 따로
                승인·반려됩니다.
              </p>
              <DataTable
                caption="등록할 제안"
                rows={body().cooperatives}
                rowKey={(c) => c.cooperativeOrgId}
                columns={[
                  { key: "coop", header: "조합", cell: (c) => selected.get(c.cooperativeOrgId)?.name },
                  { key: "terms", header: "조건", className: "small", cell: (c) => termsText(c.terms ?? toTerms(terms)) },
                  {
                    key: "items",
                    header: "상품·가격",
                    className: "small",
                    cell: (c) =>
                      items
                        .map((i) => `${usable.find((o) => o.id === i.offerId)?.product.name} ${formatWon(c.prices?.[i.offerId] ?? i.unitPriceWon)}`)
                        .join(", "),
                  },
                ]}
              />
              <div className="form-inline">
                <button
                  className="btn"
                  disabled={action.busy}
                  onClick={() => setStep("edit")}
                >
                  고치기
                </button>
                <button
                  className="btn btn-primary"
                  disabled={action.busy}
                  onClick={submit}
                >
                  {selected.size}곳에 등록
                </button>
              </div>
            </div>
          )}
          <ErrorNote error={action.error} />
        </Section>
      )}
      <ListWorkspace
        title="조합별 제안·적용 현황"
        {...listState(mine)}
        isEmpty={!mine.data?.length}
        emptyMessage="보낸 제안이 없습니다."
        pagination={minePage.pagination}
      >
        <ProposalTable
          caption="조합별 제안·적용 현황"
          rows={minePage.rows}
          who="cooperative"
          actions={(p) =>
            canManage && (p.status === "pending" || p.status === "approved")
              ? [
                  {
                    label: p.status === "pending" ? "철회" : "종료",
                    danger: true,
                    onClick: () => end(p),
                  },
                ]
              : []
          }
        />
      </ListWorkspace>
    </div>
  );
}

function ProposalTable({
  caption,
  rows,
  who,
  actions,
  inline,
}: {
  caption: string;
  rows: Proposal[];
  who: "cooperative" | "supplier";
  actions: (p: Proposal) => RowAction[];
  inline?: (p: Proposal) => RowAction | undefined;
}) {
  return (
    <DataTable
      caption={caption}
      rows={rows}
      rowKey={(p) => p.id}
      columns={[
        {
          key: "name",
          header: who === "cooperative" ? "조합" : "공급자",
          sort: (p) => p[who].name,
          cell: (p) => (
            <>
              <strong>{p[who].name}</strong>{" "}
              {p.kind === "event" && (
                <Badge>
                  이벤트 {p.eventStartsOn}~{p.eventEndsOn}
                </Badge>
              )}
              {p.note && <div className="muted small">메모: {p.note}</div>}
              {p.decisionNote && (
                <div className="muted small">조합 메모: {p.decisionNote}</div>
              )}
            </>
          ),
        },
        {
          key: "items",
          header: "조건·품목",
          cell: (p) => (
            <>
              <div className="muted small">{termsText(p)}</div>
              <div className="small">
                {p.items
                  .map((i) => {
                    const lim = [
                      i.totalLimit != null ? `전체 ${i.orderedQty}/${i.totalLimit}개` : null,
                      i.perStoreLimit != null ? `매장당 ${i.perStoreLimit}개` : null,
                      i.perOrderLimit != null ? `1회 ${i.perOrderLimit}개` : null,
                    ].filter(Boolean);
                    return `${i.name} ${formatWon(i.unitPriceWon)}(일반 ${formatWon(i.supplyPriceWon)})${lim.length ? ` [${lim.join(", ")}]` : ""}`;
                  })
                  .join(", ")}
              </div>
            </>
          ),
        },
        {
          key: "status",
          header: "상태",
          sort: (p) => p.status,
          cell: (p) => (
            <Badge tone={proposalTone(p.status)}>
              {supplyProposalStatusLabel[p.status]}
            </Badge>
          ),
        },
        {
          key: "createdAt",
          header: "등록일",
          sort: (p) => p.createdAt,
          cell: (p) => formatDate(p.createdAt),
        },
      ]}
      menu={(p) => ({ name: p[who].name, actions: actions(p), inline: inline?.(p) })}
    />
  );
}

/** 조합 운영진: 받은 공급 조건 제안 */
export function CoopProposals({ m }: { m: MembershipView }) {
  // 상태 거르기는 주소(?proposals.status=)에 남는다
  const [lq, setLq] = useListQuery("proposals", { status: "pending" });
  const status = lq.status as SupplyProposalStatus | "";
  const setStatus = (s: SupplyProposalStatus | "") => setLq({ status: s });
  const list = useLoad(
    () =>
      api<Proposal[]>(
        `/api/org/coop-proposals${status ? `?status=${status}` : ""}`,
        { org: m.orgId },
      ),
    [m.orgId, status],
  );
  const action = useAction();
  const canDecide = m.role !== "staff";
  const decide = (p: Proposal, d: "approve" | "reject" | "end") =>
    action.run(async () => {
      let note: string | undefined;
      if (d !== "approve") {
        const text = await promptDialog(
          d === "reject"
            ? `${p.supplier.name}의 공급 조건을 반려합니다.`
            : `${p.supplier.name}의 공급 조건을 종료합니다. 회원 매장 발주에 더 이상 적용되지 않습니다.`,
          {
            label: d === "reject" ? "공급자에게 남길 반려 사유" : "공급자에게 남길 종료 사유",
            multiline: true,
            confirmLabel: d === "reject" ? "반려" : "종료",
            danger: true,
          },
        );
        if (text === null) return;
        note = text || undefined;
      } else if (
        !(await confirmDialog(
          `${p.supplier.name}의 조건을 승인할까요? 회원 매장 발주에 바로 적용되고, 같은 공급자의 앞 조건은 종료됩니다.`,
        ))
      )
        return;
      await api(`/api/org/coop-proposals/${p.id}/${d}`, {
        method: "POST",
        org: m.orgId,
        body: note ? { note } : {},
      });
      await list.reload();
    });
  const page = usePage(list.data, [m.orgId, status]);
  return (
    <ListWorkspace
      title="공급 조건 제안"
      {...listState(list)}
      isEmpty={!list.data?.length}
      filterActive={status !== ""}
      emptyMessage="받은 제안이 없습니다."
      noResultsMessage="해당하는 제안이 없습니다."
      filters={
        <div className="form-inline">
          <select
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as SupplyProposalStatus | "")
            }
            aria-label="제안 상태"
          >
            <option value="">전체</option>
            {(
              ["pending", "approved", "rejected", "withdrawn", "ended"] as const
            ).map((s) => (
              <option key={s} value={s}>
                {supplyProposalStatusLabel[s]}
              </option>
            ))}
          </select>
        </div>
      }
      pagination={page.pagination}
    >
      <p className="muted small">
        승인한 조건은 우리 조합의 승인된 회원 매장 발주에만 적용됩니다. 대금은
        매장과 공급자가 직접 주고받습니다.
      </p>
      <ErrorNote error={action.error} />
      <ProposalTable
        caption="공급 조건 제안"
        rows={page.rows}
        who="supplier"
        inline={(p) =>
          canDecide && p.status === "pending"
            ? { label: "승인", onClick: () => decide(p, "approve") }
            : undefined
        }
        actions={(p) =>
          !canDecide
            ? []
            : p.status === "pending"
              ? [{ label: "반려", danger: true, onClick: () => decide(p, "reject") }]
              : p.status === "approved"
                ? [{ label: "적용 종료", danger: true, onClick: () => decide(p, "end") }]
                : []
        }
      />
    </ListWorkspace>
  );
}

interface CoopOrderSummary {
  from: string;
  to: string;
  by: CoopOrderSummaryBy;
  total: { orders: number; stores: number; amountWon: number };
  rows: { id: string; name: string; orderCount: number; quantity: number; amountWon: number }[];
}
const byLabel: Record<CoopOrderSummaryBy, string> = { product: "상품별", store: "회원 매장별", supplier: "공급자별" };

/** 협업체 운영진: 우리 협업체 조건으로 들어온 회원 매장 발주 집계(다른 협업체 자료·연합 합산 없음) */
export function CoopOrders({ m }: { m: MembershipView }) {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  // 기간·집계 기준은 주소(?coopsum.from=·to=·by=)에 남는다
  const [lq, setLq] = useListQuery("coopsum", { from: `${today.slice(0, 8)}01`, to: today, by: "product" });
  const range = { from: lq.from, to: lq.to };
  const setRange = (r: { from: string; to: string }) => setLq(r);
  const by = lq.by as CoopOrderSummaryBy;
  const setBy = (v: CoopOrderSummaryBy) => setLq({ by: v });
  const qs = new URLSearchParams({ ...range, by }).toString();
  const data = useLoad(
    () => api<CoopOrderSummary>(`/api/org/coop-orders/summary?${qs}`, { org: m.orgId }),
    [m.orgId, qs],
  );
  const page = usePage(data.data?.rows, [m.orgId, qs]);
  return (
    <ListWorkspace
      title="조합 발주 집계"
      actions={
        <button
          className="btn"
          onClick={() => downloadFile(`/api/org/coop-orders/export?${qs}`, m.orgId, `조합발주-${byLabel[by]}-${range.from}-${range.to}.csv`)}
        >
          CSV 내려받기
        </button>
      }
      {...listState(data)}
      isEmpty={!data.data?.rows.length}
      emptyMessage="이 기간에 조합 조건으로 들어온 발주가 없습니다."
      filters={
        <div className="form-inline">
          <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="시작일" />
          ~
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="끝일" />
          <select value={by} onChange={(e) => setBy(e.target.value as CoopOrderSummaryBy)} aria-label="집계 기준">
            {(Object.keys(byLabel) as CoopOrderSummaryBy[]).map((k) => (
              <option key={k} value={k}>
                {byLabel[k]}
              </option>
            ))}
          </select>
        </div>
      }
      pagination={page.pagination}
    >
      <p className="muted small">
        우리 조합 조건(상시 조합가·이벤트 공급)으로 회원 매장이 공급자에게 보낸 발주만 셉니다. 초안·거절·취소는 빼고, 금액은 품목 공급가×수량(배송비 제외)입니다. 발주 대금은 매장과 공급자가 직접 주고받습니다.
      </p>
      {data.data && (
        <p>
          발주 <strong>{data.data.total.orders}</strong>건 · 참여 매장 <strong>{data.data.total.stores}</strong>곳 · 합계{" "}
          <strong>{formatWon(data.data.total.amountWon)}</strong>
        </p>
      )}
      <DataTable
        caption={`조합 발주 ${byLabel[by]} 집계`}
        rows={page.rows}
        rowKey={(r) => r.id}
        columns={[
          { key: "name", header: byLabel[by].replace("별", ""), sort: (r) => r.name, cell: (r) => r.name },
          { key: "orders", header: "발주 수", num: true, sort: (r) => r.orderCount, cell: (r) => r.orderCount },
          { key: "qty", header: "수량", num: true, sort: (r) => r.quantity, cell: (r) => r.quantity },
          { key: "amount", header: "금액", num: true, sort: (r) => r.amountWon, cell: (r) => formatWon(r.amountWon) },
        ]}
      />
    </ListWorkspace>
  );
}
