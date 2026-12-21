import {
  TRADE_DOCUMENT_FORMAT,
  TRADE_PHOTO_BYTES_MAX,
  TRADE_PHOTOS_MAX,
  TRADE_ROWS_MAX,
  inspectTradeDocument,
  tradeDocument,
  tradeRow,
  type TradeDocument,
  type TradeIssue,
  type TradeRow,
} from "@o4o-retail/shared";
import { useEffect, useMemo, useState } from "react";
import { ApiFailure, api, downloadFile, type MembershipView } from "../api";
import { download } from "../sheet";
import {
  Badge,
  DataTable,
  Empty,
  ErrorNote,
  ListWorkspace,
  Section,
  formatDate,
  listState,
  useAction,
  useLoad,
  usePage,
  confirmDialog,
  noticeDialog,
  useListQuery,
  Field,
} from '../ui';

type State = "draft" | "confirmed" | "duplicate";
interface ListItem {
  id: string;
  state: State;
  version: number;
  documentType: "purchase" | "return";
  sellerName: string | null;
  issuedOn: string | null;
  lineTotal: string | null;
  rowCount: number;
  channel: string;
  updatedAt: string;
  /** 정정본인지, 정정되어 집계에서 빠졌는지 (연쇄 정정의 가운데 기록은 둘 다) */
  correction: { isCorrection: boolean; corrected: boolean };
}
interface Related {
  id: string;
  state: State;
  sellerName: string | null;
  issuedOn: string | null;
  confirmedAt: string | null;
}
interface Doc {
  id: string;
  state: State;
  version: number;
  revision: string;
  document: TradeDocument;
  photos: { page: number; mimeType: string; size: number }[];
  links: Record<string, string> | null;
  duplicateOfId: string | null;
  duplicateReason: string | null;
  missingOriginalAcknowledged: boolean;
  channel: string;
  confirmedAt: string | null;
  correction: { of: Related | null; by: Related | null; draftId: string | null; reason: string | null };
}
interface Stats {
  count: number;
  net: string;
  unknownAmount: number;
  bySeller: { sellerName: string; count: number; net: string }[];
}
interface Duplicate {
  id: string;
  sellerName: string | null;
  issuedOn: string | null;
  documentNumber: string | null;
  matchedBy: ("photo" | "document" | "content")[];
}

const stateText: Record<State, [string, "ok" | "warn" | "neutral"]> = {
  draft: ["확인 전", "warn"],
  confirmed: ["확정", "ok"],
  duplicate: ["중복", "neutral"],
};
const matchText = {
  photo: "같은 사진",
  document: "같은 문서번호",
  content: "같은 내용",
};
const won = (v: string | null) =>
  v == null
    ? "—"
    : `${Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 6 })}원`;
const monthStart = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
};
const relatedText = (r: Related) =>
  `${r.issuedOn ?? "날짜 모름"} · ${r.sellerName ?? "거래처 모름"}${r.confirmedAt ? ` · ${formatDate(r.confirmedAt)} 확정` : ""}`;

/**
 * 사진 거래장 (거래명세서·납품서). 외부 AI 가 사진을 읽어 초안을 만들고, 사람이 사진과 대조해 확정한다.
 * 실제 발주·결제·재고와 분리된 매장 기록이다.
 */
export function Ledger({ m }: { m: MembershipView }) {
  const [openId, setOpenId] = useState<string | null>(null);
  // 상태 탭은 주소(?ledger.state=)에 남는다
  const [lq, setLq] = useListQuery("ledger", { state: "" });
  const filter = lq.state as State | "";
  const setFilter = (s: State | "") => setLq({ state: s });
  const list = useLoad(
    () =>
      api<ListItem[]>(
        `/api/org/trade-documents${filter ? `?state=${filter}` : ""}`,
        { org: m.orgId },
      ),
    [m.orgId, filter],
  );
  const stats = useLoad(
    () =>
      api<Stats>(`/api/org/trade-documents/stats?from=${monthStart()}`, {
        org: m.orgId,
      }),
    [m.orgId],
  );
  const docPage = usePage(list.data ?? [], filter);

  if (openId) {
    return (
      <LedgerDetail
        key={openId}
        m={m}
        id={openId}
        onOpen={setOpenId}
        onBack={() => {
          setOpenId(null);
          void list.reload();
          void stats.reload();
        }}
      />
    );
  }
  return (
    <div className="stack">
      <Section
        title="이번 달 거래장"
        aside={
          <span className="form-inline">
            <span className="muted">확정 {stats.data?.count ?? 0}건</span>
            <button
              className="btn btn-sm"
              onClick={() =>
                void downloadFile(
                  "/api/org/trade-documents/export",
                  m.orgId,
                  "거래장.csv",
                ).catch((e: unknown) => noticeDialog(e instanceof Error ? e.message : String(e)))
              }
            >
              확정 기록 내려받기(CSV)
            </button>
          </span>
        }
      >
        <ErrorNote error={stats.error} loads={[stats]} />
        {stats.data && stats.data.count === 0 && (
          <Empty>이번 달 확정한 거래명세서가 없습니다.</Empty>
        )}
        {stats.data && stats.data.count > 0 && (
          <>
            <div className="summary-row">
              <span>매입 합계(반품 차감) {won(stats.data.net)}</span>
              {stats.data.unknownAmount > 0 && (
                <span className="text-warn">
                  금액 모름 {stats.data.unknownAmount}건 제외
                </span>
              )}
            </div>
            <DataTable
              caption="거래처별 매입"
              rows={stats.data.bySeller.slice(0, 8)}
              rowKey={(s) => s.sellerName}
              columns={[
                { key: "seller", header: "거래처", cell: (s) => s.sellerName },
                { key: "count", header: "건수", className: "muted", cell: (s) => `${s.count}건` },
                { key: "net", header: "매입", num: true, cell: (s) => won(s.net) },
              ]}
            />
          </>
        )}
      </Section>

      <NewFromAi m={m} onCreated={setOpenId} />

      <ListWorkspace
        title="거래장 기록"
        filters={
          <div className="tabs tabs-sm" role="tablist">
            {(["", "draft", "confirmed", "duplicate"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                className={filter === f ? "is-active" : ""}
                onClick={() => setFilter(f)}
              >
                {f === "duplicate" ? "중복·정정됨" : f ? stateText[f][0] : "전체"}
              </button>
            ))}
          </div>
        }
        {...listState(list)}
        isEmpty={list.data?.length === 0}
        filterActive={!!filter}
        emptyMessage="기록이 없습니다. 위 안내대로 외부 AI 로 거래명세서 사진을 읽혀 초안을 만드세요."
        noResultsMessage="이 상태의 기록이 없습니다."
        pagination={docPage.pagination}
      >
        <DataTable
          caption="거래장 기록"
          rows={docPage.rows}
          rowKey={(d) => d.id}
          columns={[
            {
              key: "seller",
              header: "거래처",
              cell: (d) => (
                <>
                  {d.sellerName ?? <span className="muted">거래처 모름</span>}
                  {d.documentType === "return" && <Badge tone="bad">반품</Badge>}
                  <div className="small muted">
                    {d.rowCount}줄 · {d.channel.startsWith("mcp:") ? "외부 AI" : "화면"} · {formatDate(d.updatedAt)}
                  </div>
                </>
              ),
              sort: (d) => d.sellerName ?? "",
            },
            { key: "total", header: "품목 합계", num: true, cell: (d) => won(d.lineTotal), sort: (d) => (d.lineTotal == null ? null : Number(d.lineTotal)) },
            {
              key: "state",
              header: "상태",
              cell: (d) => (
                <>
                  <Badge tone={stateText[d.state][1]}>
                    {d.correction.corrected ? "정정됨" : stateText[d.state][0]}
                  </Badge>
                  {d.correction.isCorrection && <Badge tone="neutral">정정본</Badge>}
                </>
              ),
            },
            {
              key: "issued",
              header: "거래일",
              cell: (d) => d.issuedOn ?? <span className="muted">모름</span>,
              sort: (d) => d.issuedOn ?? "",
            },
          ]}
          menu={(d) => ({
            name: `${d.sellerName ?? "거래처 모름"} 거래명세서`,
            actions: [],
            inline: { label: d.state === "draft" ? "확인하기" : "보기", onClick: () => setOpenId(d.id) },
          })}
        />
      </ListWorkspace>
    </div>
  );
}

/** AI 연결이 없을 때: 요청문을 AI 에 주고, 답변 JSON 을 붙여 넣는다. */
function NewFromAi({
  m,
  onCreated,
}: {
  m: MembershipView;
  onCreated: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const action = useAction();
  const create = () =>
    action.run(async () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(extractJson(text));
      } catch {
        throw new Error(
          "JSON 으로 읽을 수 없습니다. AI 답변 중 { 로 시작하는 부분을 붙여 넣으세요.",
        );
      }
      const root = parsed as { format?: unknown; document?: unknown };
      const candidate =
        root && typeof root === "object" && "document" in root
          ? root.document
          : parsed;
      const r = tradeDocument.safeParse(candidate);
      if (!r.success) {
        throw new Error(
          `형식이 맞지 않습니다: ${r.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join(".")} ${i.message}`)
            .join(" / ")}`,
        );
      }
      const doc = await api<{ id: string }>("/api/org/trade-documents", {
        method: "POST",
        org: m.orgId,
        body: { requestId: crypto.randomUUID(), document: r.data },
      });
      setText("");
      onCreated(doc.id);
    });

  return (
    <Section title="거래명세서 사진으로 초안 만들기">
      <ol className="steps">
        <li>
          <strong>AI 연결을 쓴 경우</strong>: Claude·ChatGPT 에 사진을 보여 주고
          “거래장 초안으로 올려 줘”라고 하면 초안이 아래 목록에 생깁니다.
          (연결 시 ‘거래장’ 권한 동의 필요)
        </li>
        <li>
          <strong>연결 없이</strong>: 요청문을 AI 에 사진과 함께 주고, 받은 JSON
          을 아래에 붙여 넣으세요.{" "}
          <button
            className="link"
            onClick={() =>
              download("거래장-사진판독-요청문.txt", ledgerPrompt())
            }
          >
            요청문 내려받기
          </button>
        </li>
        <li>
          초안을 열어 사진과 대조해 고치고 확정합니다. 사진 원본은 초안 화면에서
          붙입니다.
        </li>
      </ol>
      <label className="field">
        AI 답변(JSON)
        <textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='{ "sellerName": …, "rows": [ … ] }'
        />
      </label>
      <div className="row-actions">
        <button
          className="btn btn-primary"
          disabled={action.busy || !text.trim()}
          onClick={create}
        >
          초안 만들기
        </button>
      </div>
      <ErrorNote error={action.error} />
    </Section>
  );
}

// ── 상세: 사진과 대조해 고치고 확정 ─────────────────────

function LedgerDetail({
  m,
  id,
  onOpen,
  onBack,
}: {
  m: MembershipView;
  id: string;
  /** 원본·정정본으로 옮겨 가기 */
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const loaded = useLoad(
    () => api<Doc>(`/api/org/trade-documents/${id}`, { org: m.orgId }),
    [m.orgId, id],
  );
  const [doc, setDoc] = useState<Doc | null>(null);
  const [draft, setDraft] = useState<TradeDocument | null>(null);
  const [dirty, setDirty] = useState(false);
  const [ack, setAck] = useState(false);
  const [dups, setDups] = useState<Duplicate[] | null>(null);
  // 다른 사람·외부 AI 가 먼저 고쳤을 때: 화면의 고친 내용은 그대로 두고, 최신 자료는 사람이 불러온다
  const [stale, setStale] = useState(false);
  const [decision, setDecision] = useState<{
    decision: "new" | "same_transaction";
    reason: string;
  }>({ decision: "new", reason: "" });
  const [correctionReason, setCorrectionReason] = useState("");
  const action = useAction();

  useEffect(() => {
    if (loaded.data) {
      setDoc(loaded.data);
      setDraft(loaded.data.document);
      setDirty(false);
      setStale(false);
    }
  }, [loaded.data]);

  const inspection = useMemo(
    () => (draft ? inspectTradeDocument(draft) : null),
    [draft],
  );
  if (!doc || !draft || !inspection) {
    return (
      <div className="stack">
        <button className="link" onClick={onBack}>
          ← 거래장 목록
        </button>
        <ErrorNote error={loaded.error} loads={[loaded]} />
      </div>
    );
  }
  const editable = doc.state === "draft";
  const unresolved = new Set(draft.unresolved);
  const issueAt = new Map<string, TradeIssue>(
    inspection.issues.map((i) => [i.path, i]),
  );

  const apply = (next: Doc) => {
    setDoc(next);
    setDraft(next.document);
    setDirty(false);
  };
  const markStale = (e: unknown): never => {
    if (e instanceof ApiFailure && (e.code === "LEDGER_CONFLICT" || e.code === "LEDGER_NOT_DRAFT")) setStale(true);
    throw e;
  };
  const reloadLatest = () =>
    action.run(async () => {
      if (dirty && !(await confirmDialog("최신 자료를 불러오면 이 화면에서 고친 내용은 사라집니다. 불러올까요?"))) return;
      await loaded.reload();
    });
  /** 값을 고치면 그 값은 사람이 확인한 것으로 보고 불확실 표시를 지운다 */
  const edit = (path: string, patch: (d: TradeDocument) => TradeDocument) => {
    setDraft((d) => {
      const next = patch(d!);
      return { ...next, unresolved: next.unresolved.filter((p) => p !== path) };
    });
    setDirty(true);
  };
  const setHeader = <K extends keyof TradeDocument>(
    k: K,
    v: TradeDocument[K],
  ) => edit(k, (d) => ({ ...d, [k]: v }));
  const setRow = (rowId: string, k: keyof TradeRow, v: string | null) =>
    edit(`rows.${rowId}.${k}`, (d) => ({
      ...d,
      rows: d.rows.map((r) => (r.id === rowId ? { ...r, [k]: v } : r)),
    }));
  // 사진과 대조해 빠진 줄은 더하고, 잘못 읽은(없는) 줄은 뺀다. 저장해야 반영된다
  const addRow = () => {
    const ids = new Set(draft.rows.map((r) => r.id));
    let n = draft.rows.length + 1;
    while (ids.has(`r${n}`)) n++;
    setDraft((d) => ({ ...d!, rows: [...d!.rows, tradeRow.parse({ id: `r${n}` })] }));
    setDirty(true);
  };
  const removeRow = (rowId: string) => {
    setDraft((d) => ({
      ...d!,
      rows: d!.rows.filter((r) => r.id !== rowId),
      unresolved: d!.unresolved.filter((p) => !p.startsWith(`rows.${rowId}.`)),
    }));
    setDirty(true);
  };
  const markChecked = (path: string) => {
    setDraft((d) => ({
      ...d!,
      unresolved: d!.unresolved.filter((p) => p !== path),
    }));
    setDirty(true);
  };

  const save = () =>
    action.run(async () => {
      const parsed = tradeDocument.safeParse(draft);
      if (!parsed.success)
        throw new Error(
          parsed.error.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join(" / "),
        );
      apply(
        await api<Doc>("/api/org/trade-documents", {
          method: "POST",
          org: m.orgId,
          body: {
            requestId: crypto.randomUUID(),
            documentId: doc.id,
            expectedVersion: doc.version,
            document: parsed.data,
          },
        }).catch(markStale),
      );
    });

  const confirm = () =>
    action.run(async () => {
      try {
        apply(
          await api<Doc>(`/api/org/trade-documents/${doc.id}/confirm`, {
            method: "POST",
            org: m.orgId,
            body: {
              expectedVersion: doc.version,
              expectedRevision: doc.revision,
              acknowledgeMissingOriginal: ack,
              ...(dups
                ? { duplicateResolution: doc.correction.of ? { ...decision, decision: "new" as const } : decision }
                : {}),
              ...(doc.correction.of ? { correctionReason } : {}),
            },
          }),
        );
        setDups(null);
      } catch (e) {
        if (
          e instanceof ApiFailure &&
          e.code === "LEDGER_DUPLICATE_REVIEW_REQUIRED"
        ) {
          setDups((e.details as { duplicates: Duplicate[] }).duplicates);
        }
        return markStale(e);
      }
    });

  // 확정 기록이 틀렸을 때: 원본은 그대로 두고 내용을 복사한 정정 초안을 연다(이미 있으면 그 초안)
  const startCorrection = () =>
    action.run(async () => {
      const next = await api<Doc>(`/api/org/trade-documents/${doc.id}/correction`, {
        method: "POST",
        org: m.orgId,
      });
      onOpen(next.id);
    });

  const remove = () =>
    action.run(async () => {
      if (
        !(await confirmDialog(
          doc.correction.of
            ? "이 정정 초안을 지울까요? 원본 기록은 그대로 남고 계속 집계됩니다."
            : "이 초안을 지울까요? 사진과 고친 기록도 함께 지워집니다.",
        ))
      )
        return;
      await api(`/api/org/trade-documents/${doc.id}/delete`, {
        method: "POST",
        org: m.orgId,
        body: { expectedVersion: doc.version },
      });
      onBack();
    });

  const input = (
    path: string,
    value: string | null,
    onChange: (v: string | null) => void,
    opts: { label: string; numeric?: boolean; wide?: boolean },
  ) => {
    const issue = issueAt.get(path);
    const flagged = unresolved.has(path);
    return (
      <span
        className={`cell ${issue ? "has-issue" : flagged ? "is-unresolved" : ""} ${opts.wide ? "wide" : ""}`}
        title={issue?.message ?? (flagged ? "확실하지 않은 값" : undefined)}
      >
        <input
          aria-label={opts.label}
          value={value ?? ""}
          inputMode={opts.numeric ? "decimal" : undefined}
          disabled={!editable}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : e.target.value)
          }
        />
        {flagged && editable && (
          <button
            className="link small"
            onClick={() => markChecked(path)}
            aria-label={`${opts.label} 확인함`}
          >
            확인
          </button>
        )}
      </span>
    );
  };

  return (
    <div className="stack">
      <div className="row-actions">
        <button className="link" onClick={onBack}>
          ← 거래장 목록
        </button>
        <Badge tone={stateText[doc.state][1]}>{doc.correction.by ? "정정됨" : stateText[doc.state][0]}</Badge>
        {doc.correction.of && <Badge tone="neutral">정정본</Badge>}
        <span className="small muted">
          판 {doc.version} ·{" "}
          {doc.channel.startsWith("mcp:")
            ? "외부 AI 가 만든 초안"
            : "화면에서 만든 초안"}
          {doc.confirmedAt && ` · ${formatDate(doc.confirmedAt)} 확정`}
        </span>
      </div>
      {doc.correction.by ? (
        <div className="note note-info" role="status">
          정정된 기록입니다. 집계·내려받기에서 빠지고 내용·사진은 그대로 남습니다.
          {doc.correction.reason && <span>정정 사유: {doc.correction.reason}</span>}
          {doc.duplicateReason && <span>확정 때 중복 판단 사유: {doc.duplicateReason}</span>}
          <span className="row-actions">
            <button className="btn btn-sm" onClick={() => onOpen(doc.correction.by!.id)}>
              정정본 보기
            </button>
          </span>
        </div>
      ) : (
        doc.state === "duplicate" && (
          <div className="note note-info">
            같은 거래로 판단한 기록입니다: {doc.duplicateReason}
          </div>
        )
      )}
      {doc.correction.of && (
        <div className="note note-info">
          {editable
            ? "확정한 기록을 고치는 정정 초안입니다. 확정하기 전까지 원본이 그대로 집계됩니다. "
            : "정정해서 확정한 기록입니다. "}
          원본: {relatedText(doc.correction.of)}{" "}
          <span className="row-actions">
            <button className="btn btn-sm" onClick={() => onOpen(doc.correction.of!.id)}>
              원본 보기
            </button>
          </span>
        </div>
      )}
      {doc.state === "confirmed" && (
        <div className="row-actions">
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void startCorrection()}>
            {doc.correction.draftId ? "작성 중인 정정 초안 열기" : "정정 초안 만들기"}
          </button>
          <span className="small muted">
            확정한 내용이 틀렸으면 정정 초안을 고쳐 확정하세요. 그때 이 기록은 집계에서 빠지고 내용·사진은 남습니다.
          </span>
        </div>
      )}
      {doc.state === "confirmed" && <ErrorNote error={action.error} />}

      {stale && (
        <div className="note note-warn" role="status">
          다른 사람이나 외부 AI 가 먼저 이 명세서를 바꿨습니다. 이 화면에서 고친 내용은 그대로 남아 있으니, 필요한 값을 옮겨 적은 뒤 최신 자료를 불러와 다시 고치세요.{" "}
          <button className="btn btn-sm" disabled={action.busy} onClick={() => void reloadLatest()}>
            최신 자료 불러오기
          </button>
        </div>
      )}
      <div className="ledger-layout">
        <Photos
          m={m}
          doc={doc}
          editable={editable && !dirty}
          onChange={apply}
        />

        <Section title="명세서 내용">
          <div className="form grid-3">
            <label>
              구분
              <select
                value={draft.documentType}
                disabled={!editable}
                onChange={(e) =>
                  setHeader(
                    "documentType",
                    e.target.value as TradeDocument["documentType"],
                  )
                }
              >
                <option value="purchase">매입</option>
                <option value="return">반품</option>
              </select>
            </label>
            <label>
              거래처
              {input(
                "sellerName",
                draft.sellerName,
                (v) => setHeader("sellerName", v),
                { label: "거래처" },
              )}
            </label>
            <label>
              거래일
              {input(
                "issuedOn",
                draft.issuedOn,
                (v) => setHeader("issuedOn", v),
                { label: "거래일" },
              )}
            </label>
            <label>
              문서번호
              {input(
                "documentNumber",
                draft.documentNumber,
                (v) => setHeader("documentNumber", v),
                { label: "문서번호" },
              )}
            </label>
            <label>
              거래처 사업자번호
              {input(
                "sellerBusinessNumber",
                draft.sellerBusinessNumber,
                (v) => setHeader("sellerBusinessNumber", v),
                { label: "거래처 사업자번호" },
              )}
            </label>
            <label>
              품목 합계(명세서)
              {input(
                "statedLineTotal",
                draft.statedLineTotal,
                (v) => setHeader("statedLineTotal", v),
                { label: "품목 합계", numeric: true },
              )}
            </label>
          </div>

          <div className="table-scroll">
            <table className="table ledger-rows">
              <thead>
                <tr>
                  <th>품명 · 규격</th>
                  <th className="num">수량</th>
                  <th>단위</th>
                  <th className="num">단가</th>
                  <th className="num">금액</th>
                  <th>조정 · 사유</th>
                  <th>바코드</th>
                  {editable && <th><span className="sr-only">줄 빼기</span></th>}
                </tr>
              </thead>
              <tbody>
                {draft.rows.map((r) => {
                  const p = (f: string) => `rows.${r.id}.${f}`;
                  return (
                    <tr key={r.id}>
                      <td>
                        {input(
                          p("productName"),
                          r.productName,
                          (v) => setRow(r.id, "productName", v),
                          { label: `${r.id} 품명`, wide: true },
                        )}
                        {input(
                          p("packageText"),
                          r.packageText,
                          (v) => setRow(r.id, "packageText", v),
                          { label: `${r.id} 규격`, wide: true },
                        )}
                      </td>
                      <td>
                        {input(
                          p("quantity"),
                          r.quantity,
                          (v) => setRow(r.id, "quantity", v),
                          { label: `${r.id} 수량`, numeric: true },
                        )}
                      </td>
                      <td>
                        {input(
                          p("unit"),
                          r.unit,
                          (v) => setRow(r.id, "unit", v),
                          { label: `${r.id} 단위` },
                        )}
                      </td>
                      <td>
                        {input(
                          p("unitPrice"),
                          r.unitPrice,
                          (v) => setRow(r.id, "unitPrice", v),
                          { label: `${r.id} 단가`, numeric: true },
                        )}
                      </td>
                      <td>
                        {input(
                          p("amount"),
                          r.amount,
                          (v) => setRow(r.id, "amount", v),
                          { label: `${r.id} 금액`, numeric: true },
                        )}
                      </td>
                      <td>
                        {input(
                          p("amountAdjustment"),
                          r.amountAdjustment,
                          (v) => setRow(r.id, "amountAdjustment", v ?? "0"),
                          { label: `${r.id} 조정`, numeric: true },
                        )}
                        {input(
                          p("adjustmentReason"),
                          r.adjustmentReason,
                          (v) => setRow(r.id, "adjustmentReason", v),
                          { label: `${r.id} 조정 사유`, wide: true },
                        )}
                      </td>
                      <td>
                        {input(
                          p("barcode"),
                          r.barcode,
                          (v) => setRow(r.id, "barcode", v),
                          { label: `${r.id} 바코드` },
                        )}
                        {doc.links?.[r.id] && (
                          <span className="small muted">상품 연결됨</span>
                        )}
                      </td>
                      {editable && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={draft.rows.length <= 1}
                            title={draft.rows.length <= 1 ? "품목 줄이 하나 이상 있어야 합니다" : undefined}
                            aria-label={`${r.productName ?? r.id} 줄 빼기`}
                            onClick={() => removeRow(r.id)}
                          >
                            빼기
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {editable && draft.rows.length < TRADE_ROWS_MAX && (
            <div className="row-actions">
              <button type="button" className="btn btn-sm" onClick={addRow}>
                줄 추가
              </button>
            </div>
          )}
          <div className="summary-row">
            <span>
              줄 금액 합{" "}
              {inspection.lineTotal == null
                ? "모름"
                : won(inspection.lineTotal)}
            </span>
            <span>명세서 합계 {won(draft.statedLineTotal)}</span>
          </div>

          {(inspection.issues.length > 0 || inspection.warnings.length > 0) && (
            <ul className="issues">
              {inspection.issues.map((i, k) => (
                <li key={`i${k}`} className="text-bad">
                  {label(i.path)}: {i.message}
                </li>
              ))}
              {inspection.warnings.map((w, k) => (
                <li key={`w${k}`} className="muted">
                  {label(w.path)}: {w.message}
                </li>
              ))}
            </ul>
          )}

          {editable && (
            <>
              {dups && (
                <div className="review-target">
                  <strong>이미 확정한 기록과 겹칩니다</strong>
                  <ul>
                    {dups.map((d) => (
                      <li key={d.id}>
                        {d.issuedOn ?? "날짜 모름"} ·{" "}
                        {d.sellerName ?? "거래처 모름"}{" "}
                        {d.documentNumber && `· ${d.documentNumber}`} —{" "}
                        {d.matchedBy.map((x) => matchText[x]).join(", ")}
                      </li>
                    ))}
                  </ul>
                  {doc.correction.of ? (
                    // 정정본은 다른 기록의 중복으로 둘 수 없다(서버가 거절). 다른 거래로만 확정한다.
                    <p className="small">
                      정정본은 다른 기록의 중복으로 남길 수 없습니다. 다른 거래가 맞으면 판단 사유를 적고 확정하세요. 위 기록과 같은 거래라면 이 정정 초안을 지우고, 위 기록을 열어 정정하세요.
                    </p>
                  ) : (
                  <>
                  <label className="check">
                    <input
                      type="radio"
                      checked={decision.decision === "new"}
                      onChange={() =>
                        setDecision({ ...decision, decision: "new" })
                      }
                    />{" "}
                    다른 거래입니다 (새로 확정)
                  </label>
                  <label className="check">
                    <input
                      type="radio"
                      checked={decision.decision === "same_transaction"}
                      onChange={() =>
                        setDecision({
                          ...decision,
                          decision: "same_transaction",
                        })
                      }
                    />{" "}
                    같은 거래입니다 (중복으로 남김)
                  </label>
                  </>
                  )}
                  <input
                    placeholder="판단 사유 (5자 이상)"
                    aria-label="판단 사유"
                    value={decision.reason}
                    onChange={(e) =>
                      setDecision({ ...decision, reason: e.target.value })
                    }
                  />
                </div>
              )}
              {doc.correction.of && (
                <Field label="정정 사유" hint="무엇을 왜 고쳤는지 5자 이상. 원본 기록에 함께 남습니다." required>
                  <input
                    value={correctionReason}
                    maxLength={300}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                  />
                </Field>
              )}
              {doc.photos.length === 0 &&
                (!doc.correction.of ||
                  (action.error instanceof ApiFailure && action.error.code === "LEDGER_ORIGINAL_MISSING")) && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                  />{" "}
                  원본 사진 없이 확정합니다
                </label>
              )}
              {/* 중복 판단은 위 상자에서 안내하므로 같은 오류를 다시 보이지 않는다 */}
              <ErrorNote
                error={
                  action.error instanceof ApiFailure &&
                  action.error.code === "LEDGER_DUPLICATE_REVIEW_REQUIRED"
                    ? null
                    : action.error
                }
              />
              <div className="row-actions">
                <button
                  className="btn"
                  disabled={action.busy || !dirty}
                  onClick={save}
                >
                  고친 내용 저장
                </button>
                <button
                  className="btn btn-primary"
                  disabled={
                    action.busy ||
                    dirty ||
                    inspection.issues.length > 0 ||
                    (!!dups && decision.reason.trim().length < 5) ||
                    (!!doc.correction.of && correctionReason.trim().length < 5)
                  }
                  onClick={confirm}
                  title={dirty ? "고친 내용을 먼저 저장하세요" : undefined}
                >
                  {doc.correction.of ? "정정해서 확정합니다" : "사진과 대조했고 확정합니다"}
                </button>
                <button
                  className="btn btn-sm"
                  disabled={action.busy}
                  onClick={remove}
                >
                  {doc.correction.of ? "정정 초안 지우기" : "초안 지우기"}
                </button>
              </div>
              <p className="small muted">
                확정하면 품명·바코드가 공통 상품 DB에 등록 요청됩니다(가격은
                넘기지 않음). 재고·발주·결제는 바뀌지 않습니다.
              </p>
            </>
          )}
        </Section>
      </div>
    </div>
  );
}

const fieldLabel: Record<string, string> = {
  sellerName: "거래처",
  issuedOn: "거래일",
  documentNumber: "문서번호",
  statedLineTotal: "품목 합계",
  sellerBusinessNumber: "사업자번호",
  productName: "품명",
  quantity: "수량",
  unit: "단위",
  unitPrice: "단가",
  amount: "금액",
  adjustmentReason: "조정 사유",
  barcode: "바코드",
  manufacturer: "제조사",
};
function label(path: string) {
  const parts = path.split(".");
  if (parts[0] === "rows")
    return `${parts[1]} 줄 ${fieldLabel[parts[2]!] ?? parts[2]}`;
  return fieldLabel[path] ?? path;
}

/** 사진은 업무 헤더가 필요해 fetch 로 받아 화면에서만 쓰는 주소로 보여 준다. */
function Photos({
  m,
  doc,
  editable,
  onChange,
}: {
  m: MembershipView;
  doc: Doc;
  editable: boolean;
  onChange: (d: Doc) => void;
}) {
  const [urls, setUrls] = useState<Record<number, string>>({});
  const action = useAction();
  const key =
    doc.photos.map((p) => `${p.page}:${p.size}`).join(",") + doc.version;

  useEffect(() => {
    let cancelled = false;
    const made: string[] = [];
    void (async () => {
      const next: Record<number, string> = {};
      for (const p of doc.photos) {
        const res = await fetch(
          `/api/org/trade-documents/${doc.id}/photos/${p.page}`,
          { headers: { "x-org-id": m.orgId }, credentials: "include" },
        );
        if (!res.ok) continue;
        const url = URL.createObjectURL(await res.blob());
        made.push(url);
        next[p.page] = url;
      }
      if (!cancelled) setUrls(next);
    })();
    return () => {
      cancelled = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const upload = (file: File) =>
    action.run(async () => {
      const dataBase64 = await toUploadBase64(file);
      onChange(
        await api<Doc>(`/api/org/trade-documents/${doc.id}/photos`, {
          method: "POST",
          org: m.orgId,
          body: { expectedVersion: doc.version, dataBase64 },
        }),
      );
    });
  const remove = (page: number) =>
    action.run(async () =>
      onChange(
        await api<Doc>(
          `/api/org/trade-documents/${doc.id}/photos/${page}/delete`,
          {
            method: "POST",
            org: m.orgId,
            body: { expectedVersion: doc.version },
          },
        ),
      ),
    );

  return (
    <Section
      title="원본 사진"
      aside={
        <span className="muted">
          {doc.photos.length}/{TRADE_PHOTOS_MAX}
        </span>
      }
    >
      {doc.photos.length === 0 && (
        <Empty>사진이 없습니다. 대조하려면 거래명세서 사진을 붙이세요.</Empty>
      )}
      <div className="photo-list">
        {doc.photos.map((p) => (
          <figure key={p.page}>
            {urls[p.page] ? (
              <a href={urls[p.page]} target="_blank" rel="noopener noreferrer">
                <img src={urls[p.page]} alt={`거래명세서 ${p.page}쪽`} />
              </a>
            ) : (
              <div className="photo-placeholder" />
            )}
            <figcaption className="small muted">
              {p.page}쪽 · {Math.round(p.size / 1024)}KB
              {editable && (
                <button className="link small" onClick={() => remove(p.page)}>
                  빼기
                </button>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      {editable && doc.photos.length < TRADE_PHOTOS_MAX && (
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          aria-label="사진 붙이기"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = "";
          }}
        />
      )}
      {doc.state === "draft" && !editable && (
        <p className="small muted">
          고친 내용을 저장한 뒤 사진을 바꿀 수 있습니다.
        </p>
      )}
      <ErrorNote error={action.error} />
    </Section>
  );
}

/** 2MB 를 넘는 사진은 긴 변 2000px JPEG 으로 줄여 올린다. 원본 비율·내용은 그대로. */
export async function toUploadBase64(file: File): Promise<string> {
  let blob: Blob = file;
  if (file.size > TRADE_PHOTO_BYTES_MAX) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    for (const q of [0.85, 0.7, 0.55]) {
      blob = await new Promise<Blob>((ok) =>
        canvas.toBlob((b) => ok(b!), "image/jpeg", q),
      );
      if (blob.size <= TRADE_PHOTO_BYTES_MAX) break;
    }
    if (blob.size > TRADE_PHOTO_BYTES_MAX)
      throw new Error(
        "사진을 2MB 이하로 줄이지 못했습니다. 더 작은 사진을 올려 주세요.",
      );
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function extractJson(s: string) {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : s;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}

/** AI 연결 없이 쓸 때의 사진 판독 요청문 (MCP 도구 설명과 같은 규칙) */
export function ledgerPrompt() {
  return `첨부한 거래명세서(납품서) 사진을 읽어 아래 JSON 하나로만 답해 주세요. (형식 ${TRADE_DOCUMENT_FORMAT})

규칙
- 사진에 보이는 그대로 적습니다. 품명·규격(packageText)·단위는 원문대로, 묶음을 낱개로 바꾸는 등 환산하지 않습니다.
- 금액·수량은 따옴표 안의 숫자("12000", "1.5")로, 쉼표·원 표시 없이 적습니다.
- 할인·에누리 등 줄 금액 조정은 amountAdjustment(음수 가능)와 adjustmentReason 에 적습니다.
- statedLineTotal 은 명세서에 적힌 품목 합계(공급가액 합계)입니다. 세금 포함 청구액을 넣지 않습니다.
- 읽지 못하거나 확실하지 않은 값은 추측하지 말고 null 로 두고, 그 경로를 unresolved 에 적습니다. 예: "issuedOn", "rows.r3.quantity"
- 줄 id 는 r1, r2 … 순서대로 붙입니다.
- taxTreatment: included(부가세 포함 단가) / excluded(별도) / exempt(면세) / unknown

형식
{
  "documentType": "purchase",
  "sellerName": "거래처 상호",
  "sellerBusinessNumber": "1234567890",
  "buyerBusinessNumber": null,
  "documentNumber": "문서번호",
  "issuedOn": "YYYY-MM-DD",
  "taxTreatment": "excluded",
  "statedLineTotal": "34000",
  "rows": [
    { "id": "r1", "productName": "품명", "packageText": "50ml", "barcode": null, "quantity": "2", "unit": "개", "unitPrice": "12000", "amount": "24000", "amountAdjustment": "0", "adjustmentReason": null }
  ],
  "unresolved": []
}
`;
}
