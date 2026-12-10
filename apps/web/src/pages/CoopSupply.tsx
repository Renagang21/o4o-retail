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
  Empty,
  ErrorNote,
  Section,
  confirmDialog,
  promptDialog,
  formatDate,
  formatWon,
  useAction,
  useLoad,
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
  const [draft, setDraft] = useState({ q: "", industry: "", region: "" });
  const [query, setQuery] = useState(draft);
  const [page, setPage] = useState(1);
  const size = 20;
  const list = useLoad(() => {
    const p = new URLSearchParams({ page: String(page), size: String(size) });
    if (query.q) p.set("q", query.q);
    if (query.industry) p.set("industry", query.industry);
    if (query.region) p.set("region", query.region);
    return api<Page<CoopCard>>(`${endpoint}?${p}`, { org: m.orgId });
  }, [m.orgId, endpoint, query.q, query.industry, query.region, page]);
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / size));
  const selectable = (list.data?.items ?? []).filter(
    (c) => !disabledReason?.(c),
  );
  const allOnPage =
    selectable.length > 0 && selectable.every((c) => selected.has(c.id));
  const toggle = (c: CoopCard, on: boolean) => {
    const next = new Map(selected);
    if (on) next.set(c.id, c);
    else next.delete(c.id);
    onChange(next);
  };

  return (
    <div className="stack-sm">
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
        <select
          value={draft.industry}
          onChange={(e) => setDraft({ ...draft, industry: e.target.value })}
          aria-label="업종"
        >
          <option value="">전체 업종</option>
          {coopIndustries.map((i) => (
            <option key={i} value={i}>
              {coopIndustryLabel[i]}
            </option>
          ))}
        </select>
        <select
          value={draft.region}
          onChange={(e) => setDraft({ ...draft, region: e.target.value })}
          aria-label="지역"
        >
          <option value="">전체 지역</option>
          {koreanRegions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button className="btn">찾기</button>
      </form>
      <ErrorNote error={list.error} loads={[list]} />
      {list.data && (
        <p className="muted small">
          {list.data.total}곳 · {page}/{pages}쪽
        </p>
      )}
      {list.data?.items.length === 0 && (
        <Empty>조건에 맞는 협동조합이 없습니다.</Empty>
      )}
      {(list.data?.items.length ?? 0) > 0 && (
        <table className="table table-cards">
          <thead>
            <tr>
              <th>
                {!onOpen && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={allOnPage}
                      disabled={selectable.length === 0}
                      onChange={(e) => {
                        const next = new Map(selected);
                        for (const c of selectable)
                          e.target.checked
                            ? next.set(c.id, c)
                            : next.delete(c.id);
                        onChange(next);
                      }}
                      aria-label="이 쪽 모두 선택"
                    />{" "}
                    이 쪽 모두
                  </label>
                )}
              </th>
              <th>조합</th>
              <th>업종·지역</th>
              <th className="num">회원 매장</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map((c) => {
              const reason = disabledReason?.(c) ?? null;
              return (
                <tr key={c.id} className={reason ? "is-dim" : ""}>
                  <td>
                    {onOpen ? (
                      <button
                        className="btn btn-sm"
                        disabled={!!reason}
                        onClick={() => onOpen(c)}
                        aria-label={`${c.name} 소개 보기`}
                      >
                        소개 보기
                      </button>
                    ) : (
                      <input
                        type="checkbox"
                        checked={selected.has(c.id)}
                        disabled={!!reason}
                        onChange={(e) => toggle(c, e.target.checked)}
                        aria-label={`${c.name} 선택`}
                      />
                    )}
                  </td>
                  <td>
                    <strong>{c.name}</strong>
                    {reason && <Badge tone="warn">{reason}</Badge>}
                    {c.approvedProposalId && !reason && (
                      <Badge tone="ok">조건 적용 중</Badge>
                    )}
                    <div className="muted small">{c.intro}</div>
                  </td>
                  <td className="small">
                    {coopIndustryLabel[c.industry]} · {c.region}
                  </td>
                  <td className="num">{c.memberCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <div className="form-inline">
          <button
            className="btn btn-sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            이전 쪽
          </button>
          <button
            className="btn btn-sm"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            다음 쪽
          </button>
        </div>
      )}
    </div>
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
              조합마다 따로 승인됩니다 · 대금은 O4O 밖에서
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
              <table className="table table-cards">
                <thead>
                  <tr>
                    <th>상품</th>
                    <th className="num">일반 공급가</th>
                    <th className="num">{eventOn ? "이벤트 공급가" : "조합 공급가"}</th>
                    {eventOn && (
                      <>
                        <th className="num">전체 한도</th>
                        <th className="num">매장당 한도</th>
                        <th className="num">1회 한도</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {usable.map((o) => (
                    <tr key={o.id}>
                      <td>{o.product.name}</td>
                      <td className="num">{formatWon(o.supplyPriceWon)}</td>
                      <td className="num">
                        <input
                          className="input-sm num"
                          type="number"
                          min={1}
                          placeholder="빼기"
                          value={prices[o.id] ?? ""}
                          onChange={(e) =>
                            setPrices({ ...prices, [o.id]: e.target.value })
                          }
                          aria-label={`${o.product.name} 조합 공급가`}
                        />
                      </td>
                      {eventOn &&
                        (["totalLimit", "perStoreLimit", "perOrderLimit"] as const).map((k) => (
                          <td className="num" key={k}>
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
                              aria-label={`${o.product.name} ${k === "totalLimit" ? "전체" : k === "perStoreLimit" ? "매장당" : "1회"} 한도`}
                            />
                          </td>
                        ))}
                    </tr>
                  ))}
                </tbody>
              </table>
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
              <table className="table table-cards">
                <thead>
                  <tr>
                    <th>조합</th>
                    <th>조건</th>
                    <th>상품·가격</th>
                  </tr>
                </thead>
                <tbody>
                  {body().cooperatives.map((c) => (
                    <tr key={c.cooperativeOrgId}>
                      <td>{selected.get(c.cooperativeOrgId)?.name}</td>
                      <td className="small">
                        {termsText(c.terms ?? toTerms(terms))}
                      </td>
                      <td className="small">
                        {items
                          .map(
                            (i) =>
                              `${usable.find((o) => o.id === i.offerId)?.product.name} ${formatWon(c.prices?.[i.offerId] ?? i.unitPriceWon)}`,
                          )
                          .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
      <Section title="조합별 제안·적용 현황">
        <ErrorNote error={mine.error} loads={[mine]} />
        {mine.data?.length === 0 && <Empty>보낸 제안이 없습니다.</Empty>}
        <ProposalTable
          rows={mine.data ?? []}
          who="cooperative"
          actions={(p) =>
            canManage &&
            (p.status === "pending" || p.status === "approved") && (
              <button
                className="btn btn-sm"
                disabled={action.busy}
                onClick={() => end(p)}
              >
                {p.status === "pending" ? "철회" : "종료"}
              </button>
            )
          }
        />
      </Section>
    </div>
  );
}

function ProposalTable({
  rows,
  who,
  actions,
}: {
  rows: Proposal[];
  who: "cooperative" | "supplier";
  actions: (p: Proposal) => React.ReactNode;
}) {
  return (
    <table className="table table-stack">
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td>
              <strong>{p[who].name}</strong>{" "}
              <Badge tone={proposalTone(p.status)}>
                {supplyProposalStatusLabel[p.status]}
              </Badge>{" "}
              {p.kind === "event" && (
                <Badge>
                  이벤트 {p.eventStartsOn}~{p.eventEndsOn}
                </Badge>
              )}
              <div className="muted small">
                {formatDate(p.createdAt)} · {termsText(p)}
              </div>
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
              {p.note && <div className="muted small">메모: {p.note}</div>}
              {p.decisionNote && (
                <div className="muted small">조합 메모: {p.decisionNote}</div>
              )}
            </td>
            <td className="actions">{actions(p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 조합 운영진: 받은 공급 조건 제안 */
export function CoopProposals({ m }: { m: MembershipView }) {
  const [status, setStatus] = useState<SupplyProposalStatus | "">("pending");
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
  return (
    <Section
      title="공급 조건 제안"
      aside={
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
      }
    >
      <p className="muted small">
        승인한 조건은 우리 조합의 승인된 회원 매장 발주에만 적용됩니다. 대금은
        O4O 밖에서 매장과 공급자가 주고받습니다.
      </p>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {list.data?.length === 0 && <Empty>해당하는 제안이 없습니다.</Empty>}
      <ProposalTable
        rows={list.data ?? []}
        who="supplier"
        actions={(p) =>
          canDecide && (
            <>
              {p.status === "pending" && (
                <>
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={action.busy}
                    onClick={() => decide(p, "approve")}
                  >
                    승인
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={action.busy}
                    onClick={() => decide(p, "reject")}
                  >
                    반려
                  </button>
                </>
              )}
              {p.status === "approved" && (
                <button
                  className="btn btn-sm"
                  disabled={action.busy}
                  onClick={() => decide(p, "end")}
                >
                  적용 종료
                </button>
              )}
            </>
          )
        }
      />
    </Section>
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
  const [range, setRange] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [by, setBy] = useState<CoopOrderSummaryBy>("product");
  const qs = new URLSearchParams({ ...range, by }).toString();
  const data = useLoad(
    () => api<CoopOrderSummary>(`/api/org/coop-orders/summary?${qs}`, { org: m.orgId }),
    [m.orgId, qs],
  );
  return (
    <Section
      title="조합 발주 집계"
      aside={
        <button
          className="btn"
          onClick={() => downloadFile(`/api/org/coop-orders/export?${qs}`, m.orgId, `조합발주-${byLabel[by]}-${range.from}-${range.to}.csv`)}
        >
          CSV 내려받기
        </button>
      }
    >
      <p className="muted small">
        우리 조합 조건(상시 조합가·이벤트 공급)으로 회원 매장이 공급자에게 보낸 발주만 셉니다. 초안·거절·취소는 빼고, 금액은 품목 공급가×수량(배송비 제외)입니다. 발주 대금은 O4O 밖에서 매장과 공급자가 주고받습니다.
      </p>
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
      <ErrorNote error={data.error} loads={[data]} />
      {data.data && (
        <>
          <p>
            발주 <strong>{data.data.total.orders}</strong>건 · 참여 매장 <strong>{data.data.total.stores}</strong>곳 · 합계{" "}
            <strong>{formatWon(data.data.total.amountWon)}</strong>
          </p>
          {data.data.rows.length === 0 ? (
            <Empty>이 기간에 조합 조건으로 들어온 발주가 없습니다.</Empty>
          ) : (
            <table className="table table-cards">
              <thead>
                <tr>
                  <th>{byLabel[by].replace("별", "")}</th>
                  <th className="num">발주 수</th>
                  <th className="num">수량</th>
                  <th className="num">금액</th>
                </tr>
              </thead>
              <tbody>
                {data.data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td className="num">{r.orderCount}</td>
                    <td className="num">{r.quantity}</td>
                    <td className="num">{formatWon(r.amountWon)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Section>
  );
}
