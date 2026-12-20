import {
  EXCEL_MAX_ROWS,
  MATCH_BATCH,
  PRODUCT_INFO_FORMAT,
  normalizeGtin,
} from "@o4o-retail/shared";
import { useEffect, useMemo, useState } from "react";
import { api, type MembershipView, type Product } from "../api";
import {
  LABELS,
  barcodeText,
  chunk,
  columnLetter,
  download,
  guessColumn,
  readSpreadsheet,
  takePcSheet,
  textOf,
  type SheetFile,
} from "../sheet";
import { Badge, Empty, ErrorNote, Section, useAction } from "../ui";
import { recallColumns, rememberColumns, REMEMBERED_NOTE } from "../parts/sheetLayout";
import { ProductInfoUpload } from "./ProductInfo";

interface Candidate extends Product {
  matchedBy: "barcode" | "name";
  listed: boolean;
  hasInfo: boolean;
}
interface MatchResult {
  row: number;
  status: "invalid" | "candidates" | "not_found";
  reason?: string;
  barcode?: string | null;
  candidates: Candidate[];
  preselect?: string | null;
}

type Filter = "all" | MatchResult["status"];
const statusText: Record<
  MatchResult["status"],
  [string, "ok" | "warn" | "bad"]
> = {
  candidates: ["후보 있음", "ok"],
  not_found: ["DB에 없음", "warn"],
  invalid: ["확인 필요", "bad"],
};

/**
 * 매장 엑셀로 취급상품 확충 (IR 3장, 약국 "엑셀 상품 DB 확충" 계승).
 * 파일은 브라우저에서만 읽고 바코드·상품명 열만 보낸다. 판매가·재고·POS 코드는 읽지도 보내지도 않는다.
 * 후보 선택과 등록 요청은 사용자가 한다. 바코드 1건 일치만 미리 선택해 둔다.
 */
export function ExcelImport({ m }: { m: MembershipView }) {
  const canWrite = m.role !== "staff";
  const [sheet, setSheet] = useState<SheetFile | null>(null);
  const [cols, setCols] = useState({ barcode: -1, name: -1 });
  const [results, setResults] = useState<Map<number, MatchResult>>(new Map());
  const [choice, setChoice] = useState<Map<number, string>>(new Map());
  const [requests, setRequests] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 통신 오류 등으로 처리하지 못한 줄·상품(다시 시도용)
  const [failedRows, setFailedRows] = useState<number[]>([]);
  const [failedListings, setFailedListings] = useState<string[]>([]);
  const action = useAction();

  const fileRows = useMemo(
    () => new Map(sheet?.rows.map((r) => [r.row, r]) ?? []),
    [sheet],
  );
  const valueOf = (row: number) => {
    const cells = fileRows.get(row)?.cells ?? [];
    return {
      barcode:
        cols.barcode >= 0
          ? barcodeText(cells[cols.barcode] ?? null)
          : undefined,
      name: cols.name >= 0 ? textOf(cells[cols.name] ?? null) : undefined,
    };
  };

  // 매장 PC 에서 읽어 온 엑셀(매장 PC 화면 → '취급상품 정리로 보내기')
  useEffect(() => {
    const s = takePcSheet();
    if (!s) return;
    setSheet(s);
    const guess = { barcode: guessColumn(s.header, LABELS.barcode), name: guessColumn(s.header, LABELS.name) };
    setCols(guess);
    setNotice(`매장 PC 에서 읽은 ${s.fileName} 를 불러왔습니다.`);
    // 파일로 열 때와 같이 지난번 칸 맞춤을 불러온다(판매·재고 화면과 같은 동작)
    void recallColumns(m.orgId, 'listings', s.header, guess).then((r) => {
      if (!r.remembered) return;
      setCols(r.cols);
      setNotice(`매장 PC 에서 읽은 ${s.fileName} 를 불러왔습니다. ${REMEMBERED_NOTE}`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (file: File) =>
    action.run(async () => {
      setResults(new Map());
      setChoice(new Map());
      setRequests(new Set());
      setNotice(null);
      // 이전 파일의 실패 목록(줄 번호·상품)은 새 파일과 맞지 않는다
      setFailedRows([]);
      setFailedListings([]);
      const s = await readSpreadsheet(file, [LABELS.barcode, LABELS.name]);
      setSheet(s);
      const guess = {
        barcode: guessColumn(s.header, LABELS.barcode),
        name: guessColumn(s.header, LABELS.name),
      };
      setCols(guess);
      const r = await recallColumns(m.orgId, "listings", s.header, guess);
      if (r.remembered) {
        setCols(r.cols);
        setNotice(REMEMBERED_NOTE);
      }
    });

  const doMatch = async (rows: number[]) => {
    {
      const batches = chunk(rows, MATCH_BATCH);
      const next = new Map(results);
      const nextChoice = new Map(choice);
      const failed: number[] = [];
      for (const [i, batch] of batches.entries()) {
        setProgress(
          `대조 중… ${i * MATCH_BATCH + batch.length} / ${rows.length}`,
        );
        try {
          const res = await api<MatchResult[]>("/api/org/products/match", {
            method: "POST",
            org: m.orgId,
            body: { rows: batch.map((row) => ({ row, ...valueOf(row) })) },
          });
          for (const r of res) {
            next.set(r.row, r);
            if (r.preselect) nextChoice.set(r.row, r.preselect);
            else nextChoice.delete(r.row);
          }
        } catch {
          // 한 묶음이 실패해도 나머지는 계속 대조하고, 실패한 줄만 다시 시도할 수 있게 남긴다
          failed.push(...batch);
        }
        setResults(new Map(next));
        setChoice(new Map(nextChoice));
      }
      setFailedRows(failed);
      setProgress(null);
      // 대조가 된 칸 맞춤을 기억한다(같은 양식을 다음에 올리면 불러온다)
      if (sheet && failed.length < rows.length) rememberColumns(m.orgId, "listings", sheet.header, cols);
    }
  };
  const match = (rows: number[]) =>
    action.run(() => doMatch(rows).finally(() => setProgress(null)));

  const all = [...results.values()].sort((a, b) => a.row - b.row);
  const counts = { all: all.length, candidates: 0, not_found: 0, invalid: 0 };
  for (const r of all) counts[r.status]++;
  const shown = filter === "all" ? all : all.filter((r) => r.status === filter);

  const chosen = [...choice.entries()].filter(([row, id]) => {
    const c = results.get(row)?.candidates.find((x) => x.id === id);
    return c && !c.listed;
  });

  const addListings = () =>
    action.run(async () => {
      const ids = [...new Set(chosen.map(([, id]) => id))];
      let created = 0;
      const failed: string[] = [];
      const touched = new Set<string>();
      for (const batch of chunk(ids, MATCH_BATCH)) {
        try {
          const res = await api<{ productId: string; outcome: string }[]>("/api/org/listings/bulk", {
            method: "POST",
            org: m.orgId,
            body: { items: batch.map((productId) => ({ productId })) },
          });
          for (const r of res) {
            if (r.outcome === "failed") failed.push(r.productId);
            else touched.add(r.productId);
          }
          created += res.filter((r) => r.outcome === "created").length;
        } catch {
          failed.push(...batch);
        }
      }
      setFailedListings(failed);
      setResults(
        new Map(
          all.map((r) => [
            r.row,
            {
              ...r,
              candidates: r.candidates.map((c) =>
                touched.has(c.id) ? { ...c, listed: true } : c,
              ),
            },
          ]),
        ),
      );
      setNotice(
        `${created}개 상품을 취급상품에 추가했습니다.${failed.length ? ` ${failed.length}개는 추가하지 못했습니다(아래 ‘다시 시도’).` : ''} 판매가는 취급상품 화면에서 정할 수 있습니다.`,
      );
    });

  const requestable = [...requests].filter((row) => valueOf(row).name);
  const requestProducts = () =>
    action.run(async () => {
      const items = requestable.map((row) => {
        const v = valueOf(row);
        const bc = v.barcode ? normalizeGtin(v.barcode) : null;
        return { name: v.name!.slice(0, 120), ...(bc ? { barcode: bc } : {}) };
      });
      for (const batch of chunk(items, MATCH_BATCH)) {
        await api("/api/org/products/requests", {
          method: "POST",
          org: m.orgId,
          body: { items: batch },
        });
      }
      setRequests(new Set());
      setNotice(
        `${items.length}건을 등록 요청했습니다. 운영자 검수 전까지는 우리 매장에서만 보입니다.`,
      );
      await doMatch(requestable);
    });

  /** 취급하기로 고른 상품 중 AI 자료가 없는 것: 외부 AI 에 맡길 조사 요청문 */
  const needInfo = useMemo(() => {
    const seen = new Map<string, Candidate>();
    for (const [row, id] of choice) {
      const c = results.get(row)?.candidates.find((x) => x.id === id);
      if (c && !c.hasInfo) seen.set(c.id, c);
    }
    return [...seen.values()];
  }, [choice, results]);

  const toggleRequest = (row: number, on: boolean) => {
    const next = new Set(requests);
    if (on) next.add(row);
    else next.delete(row);
    setRequests(next);
  };

  return (
    <div className="stack">
      <Section title="엑셀로 상품 찾기">
        <p className="muted">
          가지고 있는 상품 목록(.xlsx, .csv)에서 바코드·상품명 열만 읽어 공통
          상품 DB와 대조합니다. 파일은 이 브라우저 밖으로 나가지 않으며,
          판매가·재고·POS 코드는 보내지 않습니다. 한 번에{" "}
          {EXCEL_MAX_ROWS.toLocaleString()}줄까지 읽습니다.
        </p>
        <input
          type="file"
          accept=".xlsx,.csv"
          aria-label="엑셀 파일"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void open(f);
            e.target.value = "";
          }}
        />
        {sheet && (
          <div className="stack">
            <p className="muted">
              {sheet.fileName} · {sheet.headerRow}번째 줄을 머리줄로 읽었습니다
              · 자료 {sheet.rows.length.toLocaleString()}줄
              {sheet.truncated &&
                ` (${EXCEL_MAX_ROWS.toLocaleString()}줄을 넘는 부분은 나눠서 올려 주세요)`}
            </p>
            <div className="form form-inline">
              {(["barcode", "name"] as const).map((k) => (
                <label key={k}>
                  {k === "barcode" ? "바코드 열" : "상품명 열"}
                  <select
                    value={cols[k]}
                    onChange={(e) =>
                      setCols({ ...cols, [k]: Number(e.target.value) })
                    }
                  >
                    <option value={-1}>사용 안 함</option>
                    {sheet.header.map((h, i) => (
                      <option key={i} value={i}>
                        {columnLetter(i)} · {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                className="btn btn-primary"
                disabled={
                  action.busy ||
                  (cols.barcode < 0 && cols.name < 0) ||
                  sheet.rows.length === 0
                }
                onClick={() => {
                  setResults(new Map());
                  setChoice(new Map());
                  void match(sheet.rows.map((r) => r.row));
                }}
              >
                공통 상품 DB와 대조
              </button>
            </div>
          </div>
        )}
        {progress && (
          <p className="muted" role="status">
            {progress}
          </p>
        )}
        {notice && (
          <div className="note note-info" role="status">
            {notice}
          </div>
        )}
        {failedRows.length > 0 && (
          <div className="note note-error" role="alert">
            {failedRows.length.toLocaleString()}줄은 연결 문제로 대조하지 못했습니다.{" "}
            <button className="btn btn-sm" disabled={action.busy} onClick={() => void match(failedRows)}>
              실패한 줄만 다시 대조
            </button>
          </div>
        )}
        {failedListings.length > 0 && (
          <div className="note note-error" role="alert">
            {failedListings.length}개 상품을 취급상품에 넣지 못했습니다(삭제·반려된 상품이거나 연결 문제).{" "}
            <button
              className="btn btn-sm"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  const res = await api<{ productId: string; outcome: string }[]>("/api/org/listings/bulk", {
                    method: "POST",
                    org: m.orgId,
                    body: { items: failedListings.slice(0, MATCH_BATCH).map((productId) => ({ productId })) },
                  });
                  setFailedListings([...res.filter((r) => r.outcome === "failed").map((r) => r.productId), ...failedListings.slice(MATCH_BATCH)]);
                  // 이번에 넣은 상품은 대조 결과에도 '취급 중'으로 바꾼다(다시 고르지 않게)
                  const done = new Set(res.filter((r) => r.outcome !== "failed").map((r) => r.productId));
                  setResults((prev) => new Map([...prev].map(([row, r]) => [row, { ...r, candidates: r.candidates.map((c) => (done.has(c.id) ? { ...c, listed: true } : c)) }])));
                })
              }
            >
              다시 시도
            </button>
          </div>
        )}
        <ErrorNote error={action.error} />
      </Section>

      {all.length > 0 && (
        <Section
          title="대조 결과"
          aside={
            <div className="tabs tabs-sm" role="tablist">
              {(["all", "candidates", "not_found", "invalid"] as const).map(
                (f) => (
                  <button
                    key={f}
                    role="tab"
                    aria-selected={filter === f}
                    className={filter === f ? "is-active" : ""}
                    onClick={() => setFilter(f)}
                  >
                    {f === "all" ? "전체" : statusText[f][0]} {counts[f]}
                  </button>
                ),
              )}
            </div>
          }
        >
          <p className="muted">
            바코드가 정확히 같은 상품 하나만 미리 골라 두었습니다. 상품명으로
            찾은 후보는 같은 상품인지 확인한 뒤 직접 고르세요.
          </p>
          {shown.length === 0 && <Empty>해당하는 줄이 없습니다.</Empty>}
          <div className="table-scroll">
            <table className="table match-table">
              <thead>
                <tr>
                  <th>줄</th>
                  <th>파일의 바코드 · 상품명</th>
                  <th>결과</th>
                  <th>공통 상품</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 500).map((r) => {
                  const v = valueOf(r.row);
                  return (
                    <tr key={r.row}>
                      <td className="muted">{r.row}</td>
                      <td>
                        <div className="mono">{v.barcode ?? "—"}</div>
                        <div>
                          {v.name ?? <span className="muted">상품명 없음</span>}
                        </div>
                      </td>
                      <td>
                        <Badge tone={statusText[r.status][1]}>
                          {statusText[r.status][0]}
                        </Badge>
                        {r.reason && (
                          <div className="muted small">{r.reason}</div>
                        )}
                      </td>
                      <td>
                        {r.status === "candidates" && (
                          <select
                            aria-label={`${r.row}번 줄 후보`}
                            value={choice.get(r.row) ?? ""}
                            disabled={!canWrite}
                            onChange={(e) => {
                              const next = new Map(choice);
                              if (e.target.value)
                                next.set(r.row, e.target.value);
                              else next.delete(r.row);
                              setChoice(next);
                            }}
                          >
                            <option value="">선택 안 함</option>
                            {r.candidates.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.matchedBy === "barcode"
                                  ? "[바코드] "
                                  : "[상품명] "}
                                {c.name}
                                {c.barcode ? ` · ${c.barcode}` : ""}
                                {c.status !== "verified" ? " · 검수 대기" : ""}
                                {c.listed ? " · 취급 중" : ""}
                              </option>
                            ))}
                          </select>
                        )}
                        {r.status === "not_found" && canWrite && (
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={requests.has(r.row)}
                              disabled={!v.name}
                              onChange={(e) =>
                                toggleRequest(r.row, e.target.checked)
                              }
                            />
                            {v.name
                              ? "새 상품으로 등록 요청"
                              : "상품명이 없어 요청할 수 없습니다"}
                          </label>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length > 500 && (
            <p className="muted">
              앞의 500줄만 보입니다. 위 분류로 좁혀 보세요.
            </p>
          )}
          {canWrite && (
            <div className="row-actions">
              <button
                className="btn btn-primary"
                disabled={action.busy || chosen.length === 0}
                onClick={addListings}
              >
                고른 상품 {chosen.length}개 취급 추가
              </button>
              <button
                className="btn"
                disabled={action.busy || requestable.length === 0}
                onClick={requestProducts}
              >
                체크한 {requestable.length}건 등록 요청
              </button>
            </div>
          )}
        </Section>
      )}

      {canWrite && (
        <Section title="상품 AI 자료">
          <p className="muted">
            고른 상품 중 성분·사용법·주의사항 자료가 없는 상품을 외부
            AI(ChatGPT, Claude 등)에 조사시켜 올릴 수 있습니다. 요청문에는
            상품명과 바코드만 들어갑니다. 올린 자료는 운영자가 근거를 확인한 뒤
            상품에 반영합니다.
          </p>
          <div className="row-actions">
            <button
              className="btn"
              disabled={needInfo.length === 0}
              onClick={() =>
                download("상품자료-조사요청.txt", researchPrompt(needInfo))
              }
            >
              AI 조사 요청문 내려받기 ({needInfo.length}개)
            </button>
          </div>
          <ProductInfoUpload m={m} />
        </Section>
      )}
    </div>
  );
}

/** 외부 AI 에 붙여 넣을 조사 요청문. 상품명·바코드 외 매장 정보는 넣지 않는다. */
export function researchPrompt(
  items: { name: string; barcode: string | null }[],
) {
  const list = items
    .map(
      (p, i) =>
        `${i + 1}. ${p.name}${p.barcode ? ` (바코드 ${p.barcode})` : ""}`,
    )
    .join("\n");
  return `아래 상품들의 공개 자료를 조사해 JSON 하나로 답해 주세요.

규칙
- 제조사·공식 판매처·공공기관 등 확인 가능한 https 주소의 자료만 씁니다. 근거가 없으면 그 항목을 쓰지 않습니다.
- 효능·수치를 추정하거나 과장하지 않습니다. 의약품 효능처럼 광고 규제 대상 표현은 쓰지 않습니다.
- 각 항목(sections)의 referenceUrls 는 evidence 에 적은 주소 중에서만 씁니다.
- 한 번에 20개 상품까지. 상품이 더 많으면 나눠서 답합니다.
- kind 는 product-fact(제품 정보), usage(사용법), caution(주의사항), counseling-support(고객 안내) 중 하나입니다.

형식
{
  "format": "${PRODUCT_INFO_FORMAT}",
  "items": [
    {
      "name": "상품명",
      "barcode": "바코드(아래 목록에 있을 때만)",
      "summary": "한두 문장 요약",
      "sections": [
        { "title": "성분", "kind": "product-fact", "text": "…", "referenceUrls": ["https://…"] }
      ],
      "evidence": [
        { "url": "https://…", "publisher": "출처 이름", "checkedOn": "YYYY-MM-DD" }
      ]
    }
  ]
}

상품 목록
${list}
`;
}
