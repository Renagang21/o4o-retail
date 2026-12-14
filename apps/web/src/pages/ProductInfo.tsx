import {
  PRODUCT_INFO_FORMAT,
  productInfoBatchInput,
  productInfoItem,
  type ProductInfoKind,
} from "@o4o-retail/shared";
import { useState } from "react";
import { api, type MembershipView } from "../api";
import { chunk } from "../sheet";
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, listState, useAction, useLoad, usePage } from "../ui";

export interface ProductInfoData {
  summary?: string;
  sections: {
    title: string;
    kind: ProductInfoKind;
    text: string;
    referenceUrls: string[];
  }[];
  evidence: { url: string; publisher?: string; checkedOn: string }[];
  basis?: "evidence" | "supplier";
}

export const infoKindLabel: Record<ProductInfoKind, string> = {
  "product-fact": "제품 정보",
  usage: "사용법",
  caution: "주의사항",
  "counseling-support": "고객 안내",
};

const submissionStatus = {
  pending: ["검토 대기", "warn"],
  approved: ["반영됨", "ok"],
  rejected: ["반려", "bad"],
} as const;

/** 상품 AI 자료 보기. 근거 주소는 새 창, referrer 없이 연다. */
export function ProductInfoView({ info }: { info: ProductInfoData }) {
  return (
    <div className="info">
      {info.summary && <p>{info.summary}</p>}
      {info.sections.map((s, i) => (
        <div key={i} className="info-section">
          <h4>
            {s.title} <Badge>{infoKindLabel[s.kind]}</Badge>
          </h4>
          <p className="pre">{s.text}</p>
          {s.referenceUrls.length > 0 && (
            <p className="small muted">
              근거:{" "}
              {s.referenceUrls.map((u, j) => (
                <a
                  key={j}
                  href={u}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {hostOf(u)}
                  {j < s.referenceUrls.length - 1 ? ", " : ""}
                </a>
              ))}
            </p>
          )}
        </div>
      ))}
      {info.basis === "supplier" && (
        <p className="small muted">공급자가 직접 제공한 상품 정보입니다.</p>
      )}
      {info.evidence.length > 0 && (
        <details className="small">
          <summary>출처 {info.evidence.length}건</summary>
          <ul>
            {info.evidence.map((e, i) => (
              <li key={i}>
                <a
                  href={e.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {e.publisher ?? hostOf(e.url)}
                </a>{" "}
                <span className="muted">· {e.checkedOn} 확인</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

/**
 * 외부 AI 가 만든 JSON 을 올린다. 형식이 틀린 상품은 화면에서 먼저 알려 주고 맞는 것만 보낸다.
 * 서버가 같은 규칙으로 다시 검사한다.
 */
export function ProductInfoUpload({ m }: { m: MembershipView }) {
  const [text, setText] = useState("");
  const [report, setReport] = useState<{
    ok: number;
    dup: number;
    bad: string[];
  } | null>(null);
  const subs = useLoad(
    () =>
      api<
        {
          id: string;
          name: string;
          barcode: string | null;
          status: keyof typeof submissionStatus;
          rejectReason: string | null;
          createdAt: string;
        }[]
      >("/api/org/product-info", { org: m.orgId }),
    [m.orgId],
  );
  const action = useAction();
  const subPage = usePage(subs.data);

  const submit = () =>
    action.run(async () => {
      setReport(null);
      let parsed: unknown;
      try {
        parsed = JSON.parse(extractJson(text));
      } catch {
        throw new Error(
          "JSON 으로 읽을 수 없습니다. AI 답변 중 { 로 시작하는 JSON 부분을 붙여 넣으세요.",
        );
      }
      const root = parsed as { format?: unknown; items?: unknown };
      if (root?.format !== PRODUCT_INFO_FORMAT || !Array.isArray(root.items)) {
        throw new Error(
          `format 이 "${PRODUCT_INFO_FORMAT}" 이고 items 목록이 있는 JSON 이어야 합니다.`,
        );
      }
      const bad: string[] = [];
      const good = root.items.flatMap((item, i) => {
        const r = productInfoItem.safeParse(item);
        if (r.success) return [r.data];
        const name = (item as { name?: unknown })?.name;
        bad.push(
          `${i + 1}번 ${typeof name === "string" ? name : ""}: ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`,
        );
        return [];
      });
      let ok = 0;
      let dup = 0;
      for (const items of chunk(good, 20)) {
        const body = productInfoBatchInput.parse({
          format: PRODUCT_INFO_FORMAT,
          items,
        });
        const res = await api<{ outcome: "submitted" | "duplicate" }[]>(
          "/api/org/product-info",
          { method: "POST", org: m.orgId, body },
        );
        ok += res.filter((r) => r.outcome === "submitted").length;
        dup += res.filter((r) => r.outcome === "duplicate").length;
      }
      setReport({ ok, dup, bad });
      if (bad.length === 0) setText("");
      await subs.reload();
    });

  return (
    <div className="stack">
      <label className="field">
        AI 조사 결과(JSON) 붙여 넣기
        <textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`{ "format": "${PRODUCT_INFO_FORMAT}", "items": [ … ] }`}
        />
      </label>
      <div className="row-actions">
        <input
          type="file"
          accept=".json,.txt"
          aria-label="JSON 파일"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setText(await f.text());
            e.target.value = "";
          }}
        />
        <button
          className="btn btn-primary"
          disabled={action.busy || !text.trim()}
          onClick={submit}
        >
          검토 요청
        </button>
      </div>
      <ErrorNote error={action.error} />
      {report && (
        <div
          className={`note ${report.bad.length ? "note-error" : "note-info"}`}
          role="status"
        >
          <strong>
            {report.ok}건 검토 요청
            {report.dup ? ` · ${report.dup}건은 이미 검토 대기 중` : ""}
            {report.bad.length
              ? ` · ${report.bad.length}건은 형식 오류로 보내지 않았습니다`
              : ""}
          </strong>
          {report.bad.map((b, i) => (
            <span key={i}>{b}</span>
          ))}
        </div>
      )}
      <ListWorkspace
        title="올린 AI 자료"
        level={3}
        {...listState(subs)}
        isEmpty={subs.data?.length === 0}
        emptyMessage="올린 AI 자료가 없습니다."
        pagination={subPage.pagination}
      >
        <DataTable
          caption="올린 AI 자료"
          rows={subPage.rows}
          rowKey={(s) => s.id}
          columns={[
            {
              key: "name",
              header: "상품",
              cell: (s) => (
                <>
                  {s.name} {s.barcode && <span className="mono muted">{s.barcode}</span>}
                </>
              ),
              sort: (s) => s.name,
            },
            {
              key: "status",
              header: "상태",
              cell: (s) => (
                <>
                  <Badge tone={submissionStatus[s.status][1]}>{submissionStatus[s.status][0]}</Badge>
                  {s.rejectReason && <div className="small muted">{s.rejectReason}</div>}
                </>
              ),
            },
            { key: "date", header: "올린 때", className: "muted", cell: (s) => formatDate(s.createdAt), sort: (s) => s.createdAt },
          ]}
        />
      </ListWorkspace>
    </div>
  );
}

/** AI 답변에 설명이나 ```json 울타리가 섞여 있어도 JSON 부분만 꺼낸다. */
function extractJson(s: string) {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : s;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}
