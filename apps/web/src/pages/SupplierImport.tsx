import {
  SUPPLIER_IMPORT_BATCH,
  supplierProductFields,
} from "@o4o-retail/shared";
import { useState } from "react";
import { api, type MembershipView } from "../api";
import { recallColumns, rememberColumns, REMEMBERED_NOTE } from "../parts/sheetLayout";
import {
  LABELS,
  barcodeText,
  chunk,
  columnLetter,
  guessColumn,
  readSpreadsheet,
  type SheetFile,
} from "../sheet";
import {
  Badge,
  Empty,
  ErrorNote,
  Section,
  formatDate,
  formatWon,
  useAction,
  useLoad,
} from "../ui";

type FieldKey = (typeof supplierProductFields)[number]["key"];
type Issue = { code: string; message: string };
interface CheckRow {
  row: number;
  status: "ok" | "error";
  action?: "create" | "link" | "update";
  issues: Issue[];
}
interface SubmitRow {
  row: number;
  outcome: "created" | "linked" | "updated" | "skipped";
  issues: Issue[];
}
interface Offer {
  id: string;
  supplierCode: string | null;
  supplyPriceWon: number;
  stock: number | null;
  active: boolean;
  updatedAt: string;
  product: {
    id: string;
    name: string;
    barcode: string | null;
    status: "unverified" | "verified" | "rejected";
  };
}

const actionText = {
  create: ["새 상품", "warn"],
  link: ["기존 상품 연결", "ok"],
  update: ["공급가·재고 수정", "ok"],
} as const;
const outcomeText = {
  created: ["새 상품 등록", "warn"],
  linked: ["기존 상품 연결", "ok"],
  updated: ["수정", "ok"],
  skipped: ["건너뜀", "bad"],
} as const;

/**
 * 공급자 엑셀 일괄 등록 (IR 4장, 약국 "공급자 엑셀 등록·열 매핑·중복 검사" 계승).
 * 확인 → 등록 두 단계. 등록은 묶음마다 requestId 를 붙여 다시 눌러도 두 번 반영되지 않는다.
 */
export function SupplierImport({ m }: { m: MembershipView }) {
  const canWrite = m.role !== "staff";
  const offers = useLoad(
    () => api<Offer[]>("/api/org/offers", { org: m.orgId }),
    [m.orgId],
  );
  return (
    <div className="stack">
      {canWrite && <ImportSection m={m} onDone={() => void offers.reload()} />}
      <OffersSection
        m={m}
        canWrite={canWrite}
        offers={offers.data}
        error={offers.error}
        reload={offers.reload}
      />
    </div>
  );
}

function ImportSection({
  m,
  onDone,
}: {
  m: MembershipView;
  onDone: () => void;
}) {
  const [sheet, setSheet] = useState<SheetFile | null>(null);
  const [map, setMap] = useState<Record<FieldKey, number>>(
    {} as Record<FieldKey, number>,
  );
  const [batches, setBatches] = useState<
    { requestId: string; rows: Record<string, unknown>[] }[]
  >([]);
  const [checked, setChecked] = useState<CheckRow[] | null>(null);
  const [submitted, setSubmitted] = useState<SubmitRow[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(false);
  const action = useAction();

  const open = (file: File) =>
    action.run(async () => {
      setChecked(null);
      setSubmitted(null);
      const s = await readSpreadsheet(file, Object.values(LABELS));
      setSheet(s);
      const guess = {} as Record<FieldKey, number>;
      const used = new Set<number>();
      for (const f of supplierProductFields) {
        const i = guessColumn(s.header, LABELS[f.key]);
        guess[f.key] = i >= 0 && !used.has(i) ? i : -1;
        if (i >= 0) used.add(i);
      }
      setMap(guess);
      const r = await recallColumns(m.orgId, "offers", s.header, guess);
      setRemembered(r.remembered);
      if (r.remembered) setMap(r.cols);
    });

  const missing = supplierProductFields.filter(
    (f) => f.required && !(map[f.key] >= 0),
  );

  const buildRows = () =>
    sheet!.rows.map((r) => {
      const o: Record<string, unknown> = { _row: r.row };
      for (const f of supplierProductFields) {
        const i = map[f.key];
        if (i === undefined || i < 0) continue;
        const c = r.cells[i] ?? null;
        o[f.key] = f.key === "barcode" ? barcodeText(c) : c;
      }
      return o;
    });

  const check = () =>
    action.run(async () => {
      setSubmitted(null);
      const next = chunk(buildRows(), SUPPLIER_IMPORT_BATCH).map((rows) => ({
        requestId: crypto.randomUUID(),
        rows,
      }));
      const out: CheckRow[] = [];
      try {
        for (const [i, b] of next.entries()) {
          setProgress(`확인 중… ${i + 1} / ${next.length} 묶음`);
          const res = await api<{ rows: CheckRow[] }>(
            "/api/org/supplier-import/check",
            { method: "POST", org: m.orgId, body: { rows: b.rows } },
          );
          out.push(...res.rows);
        }
      } finally {
        setProgress(null);
      }
      setBatches(next);
      setChecked(out);
    });

  const submit = () =>
    action.run(async () => {
      const out: SubmitRow[] = [];
      try {
        for (const [i, b] of batches.entries()) {
          setProgress(`등록 중… ${i + 1} / ${batches.length} 묶음`);
          const res = await api<{ rows: SubmitRow[] }>(
            "/api/org/supplier-import/submit",
            { method: "POST", org: m.orgId, body: b },
          );
          out.push(...res.rows);
        }
      } finally {
        setProgress(null);
      }
      setSubmitted(out);
      if (sheet) rememberColumns(m.orgId, "offers", sheet.header, map);
      onDone();
    });

  const summary = checked && {
    create: checked.filter((r) => r.status === "ok" && r.action === "create")
      .length,
    link: checked.filter((r) => r.status === "ok" && r.action === "link")
      .length,
    update: checked.filter((r) => r.status === "ok" && r.action === "update")
      .length,
    error: checked.filter((r) => r.status === "error").length,
  };
  const rowsToShow: (CheckRow | SubmitRow)[] = (
    submitted ??
    checked ??
    []
  ).filter(
    (r) =>
      ("outcome" in r ? r.outcome === "skipped" : r.status === "error") ||
      r.issues.length > 0,
  );

  return (
    <Section title="엑셀로 공급 상품 일괄 등록">
      <p className="muted">
        상품 목록(.xlsx, .csv)의 열을 지정하고 먼저 확인합니다. 바코드가 공통
        상품과 같으면 그 상품에 연결하고, 같은 공급자 상품코드를 다시 올리면
        공급가·재고를 고칩니다. 새 상품은 운영자 검수 전까지 매장에 보이지
        않습니다.
      </p>
      <input
        type="file"
        accept=".xlsx,.csv"
        aria-label="공급 상품 파일"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void open(f);
          e.target.value = "";
        }}
      />
      {sheet && (
        <>
          <p className="muted">
            {sheet.fileName} · {sheet.headerRow}번째 줄을 머리줄로 읽었습니다 ·
            자료 {sheet.rows.length.toLocaleString()}줄
          </p>
          {remembered && <p className="note note-info" role="status">{REMEMBERED_NOTE}</p>}
          <div className="form grid-3">
            {supplierProductFields.map((f) => (
              <label key={f.key}>
                {f.label}
                {f.required && " *"}
                <select
                  value={map[f.key] ?? -1}
                  onChange={(e) => {
                    setMap({ ...map, [f.key]: Number(e.target.value) });
                    setChecked(null);
                    setSubmitted(null);
                  }}
                >
                  <option value={-1}>사용 안 함</option>
                  {sheet.header.map((h, i) => (
                    <option key={i} value={i}>
                      {columnLetter(i)} · {h}
                    </option>
                  ))}
                </select>
                <span className="small muted">{f.hint}</span>
              </label>
            ))}
          </div>
          <div className="row-actions">
            <button
              className="btn"
              disabled={
                action.busy || missing.length > 0 || sheet.rows.length === 0
              }
              onClick={check}
            >
              확인하기
            </button>
            {missing.length > 0 && (
              <span className="muted">
                필수 열을 지정하세요: {missing.map((f) => f.label).join(", ")}
              </span>
            )}
            {checked && !submitted && (
              <button
                className="btn btn-primary"
                disabled={action.busy || checked.length === summary!.error}
                onClick={submit}
              >
                오류 줄을 빼고 {checked.length - summary!.error}줄 등록
              </button>
            )}
          </div>
        </>
      )}
      {progress && (
        <p className="muted" role="status">
          {progress}
        </p>
      )}
      <ErrorNote error={action.error} />
      {summary && !submitted && (
        <div className="summary-row">
          <span>새 상품 {summary.create}</span>
          <span>기존 상품 연결 {summary.link}</span>
          <span>공급가·재고 수정 {summary.update}</span>
          <span className={summary.error ? "text-bad" : ""}>
            오류 {summary.error}
          </span>
        </div>
      )}
      {submitted && (
        <div className="note note-info" role="status">
          <strong>
            등록을 마쳤습니다: 새 상품{" "}
            {submitted.filter((r) => r.outcome === "created").length} · 연결{" "}
            {submitted.filter((r) => r.outcome === "linked").length} · 수정{" "}
            {submitted.filter((r) => r.outcome === "updated").length} · 건너뜀{" "}
            {submitted.filter((r) => r.outcome === "skipped").length}
          </strong>
        </div>
      )}
      {rowsToShow.length > 0 && (
        <table className="table table-cards">
          <thead>
            <tr>
              <th>줄</th>
              <th>처리</th>
              <th>내용</th>
            </tr>
          </thead>
          <tbody>
            {rowsToShow.slice(0, 300).map((r) => (
              <tr key={r.row}>
                <td className="muted">{r.row}</td>
                <td>
                  {"outcome" in r ? (
                    <Badge tone={outcomeText[r.outcome][1]}>
                      {outcomeText[r.outcome][0]}
                    </Badge>
                  ) : r.status === "error" ? (
                    <Badge tone="bad">오류</Badge>
                  ) : (
                    <Badge tone={actionText[r.action!][1]}>
                      {actionText[r.action!][0]}
                    </Badge>
                  )}
                </td>
                <td>
                  {r.issues.map((x, i) => (
                    <div key={i} className="small">
                      {x.message}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function OffersSection({
  m,
  canWrite,
  offers,
  error,
  reload,
}: {
  m: MembershipView;
  canWrite: boolean;
  offers: Offer[] | null;
  error: unknown;
  reload: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<{
    id: string;
    price: string;
    stock: string;
  } | null>(null);
  const action = useAction();
  const save = (body: object, id: string) =>
    action.run(async () => {
      await api(`/api/org/offers/${id}`, {
        method: "POST",
        org: m.orgId,
        body,
      });
      setEdit(null);
      await reload();
    });

  return (
    <Section
      title="공급 상품"
      aside={<span className="muted">{offers?.length ?? 0}개</span>}
    >
      <ErrorNote error={action.error ?? error} />
      {offers?.length === 0 && <Empty>등록한 공급 상품이 없습니다.</Empty>}
      {offers && offers.length > 0 && (
        <div className="table-scroll">
          <table className="table table-cards">
            <thead>
              <tr>
                <th>상품</th>
                <th>공급자 코드</th>
                <th className="num">공급가</th>
                <th className="num">재고</th>
                <th>상태</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {offers.map((o) => {
                const editing = edit?.id === o.id;
                return (
                  <tr key={o.id} className={o.active ? "" : "is-dim"}>
                    <td>
                      {o.product.name}
                      <div className="small muted mono">
                        {o.product.barcode ?? "바코드 없음"}
                      </div>
                    </td>
                    <td className="mono">{o.supplierCode ?? "—"}</td>
                    <td className="num">
                      {editing ? (
                        <input
                          className="input-sm"
                          inputMode="numeric"
                          aria-label="공급가"
                          value={edit.price}
                          onChange={(e) =>
                            setEdit({ ...edit, price: e.target.value })
                          }
                        />
                      ) : (
                        formatWon(o.supplyPriceWon)
                      )}
                    </td>
                    <td className="num">
                      {editing ? (
                        <input
                          className="input-sm"
                          inputMode="numeric"
                          aria-label="재고"
                          value={edit.stock}
                          onChange={(e) =>
                            setEdit({ ...edit, stock: e.target.value })
                          }
                        />
                      ) : (
                        (o.stock?.toLocaleString() ?? "—")
                      )}
                    </td>
                    <td>
                      {o.product.status === "verified" ? (
                        <Badge tone="ok">검수 완료</Badge>
                      ) : (
                        <Badge tone="warn">검수 대기</Badge>
                      )}
                      {!o.active && <Badge>공급 중지</Badge>}
                      <div className="small muted">
                        {formatDate(o.updatedAt)}
                      </div>
                    </td>
                    <td className="actions">
                      {canWrite &&
                        (editing ? (
                          <>
                            <button
                              className="btn btn-sm btn-primary"
                              disabled={action.busy}
                              onClick={() => {
                                const price = Number(
                                  edit.price.replace(/[^0-9]/g, ""),
                                );
                                const stock =
                                  edit.stock.trim() === ""
                                    ? null
                                    : Number(edit.stock.replace(/[^0-9]/g, ""));
                                void save(
                                  { supplyPriceWon: price, stock },
                                  o.id,
                                );
                              }}
                            >
                              저장
                            </button>
                            <button
                              className="btn btn-sm"
                              onClick={() => setEdit(null)}
                            >
                              취소
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="btn btn-sm"
                              onClick={() =>
                                setEdit({
                                  id: o.id,
                                  price: String(o.supplyPriceWon),
                                  stock: o.stock == null ? "" : String(o.stock),
                                })
                              }
                            >
                              수정
                            </button>
                            <button
                              className="btn btn-sm"
                              disabled={action.busy}
                              onClick={() => save({ active: !o.active }, o.id)}
                            >
                              {o.active ? "공급 중지" : "다시 공급"}
                            </button>
                          </>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
