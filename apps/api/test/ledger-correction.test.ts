import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeGtin, type TradeDocumentInput } from "@o4o-retail/shared";
import {
  auditLogs,
  orders,
  payments,
  storeListings,
  storeStockSnapshots,
  tradeDocumentPhotos,
  tradeDocumentRevisions,
  tradeDocuments,
} from "../src/db/schema/index.js";
import { runRetention } from "../src/retention.js";
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from "./helpers.js";

/**
 * 확정 거래명세서 정정 (o4o-management #32 승인 최소안, 합성 자료만).
 * 원본 상세 → 정정 초안 → 정정 확정. 원본·사진·사유·이력은 남고, 집계·건수·CSV 에는 유효한 정정본 한 건만 들어간다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, "0")}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error("unreachable");
}
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** 실제 거래 34,000원 (수분크림 2×12,000 + 핸드크림 1박스 10,000) */
const real = (over: Partial<TradeDocumentInput> = {}): TradeDocumentInput => ({
  documentType: "purchase",
  sellerName: "가상 유통",
  issuedOn: "2026-12-03",
  documentNumber: `INV-${randomUUID().slice(0, 6)}`,
  taxTreatment: "excluded",
  statedLineTotal: "34000",
  rows: [
    { id: "r1", productName: "가상 수분크림", barcode: newGtin(), quantity: "2", unit: "개", unitPrice: "12000", amount: "24000" },
    { id: "r2", productName: "가상 핸드크림", quantity: "1", unit: "박스", unitPrice: "10000", amount: "10000" },
  ],
  ...over,
});
/** 잘못 읽어 확정한 원본 29,000원 (핸드크림 단가·금액을 5,000 으로, 문서번호도 잘못 읽음) */
const misread = (doc: TradeDocumentInput): TradeDocumentInput => ({
  ...doc,
  documentNumber: `${doc.documentNumber}-X`,
  statedLineTotal: "29000",
  rows: [doc.rows[0]!, { ...doc.rows[1]!, unitPrice: "5000", amount: "5000" }],
});

async function store(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, "store", `${label} 매장`);
  return { owner, org };
}
const prepare = (c: Client, org: string, document: TradeDocumentInput, extra: object = {}) =>
  c.request("POST", "/api/org/trade-documents", { org, body: { requestId: randomUUID(), document, ...extra } });
const confirm = (c: Client, org: string, doc: { id: string; version: number; revision: string }, extra: object = {}) =>
  c.request("POST", `/api/org/trade-documents/${doc.id}/confirm`, {
    org,
    body: { expectedVersion: doc.version, expectedRevision: doc.revision, ...extra },
  });
const correct = (c: Client, org: string, id: string) =>
  c.request("POST", `/api/org/trade-documents/${id}/correction`, { org });
const get = (c: Client, org: string, id: string) => c.request("GET", `/api/org/trade-documents/${id}`, { org });
const stats = (c: Client, org: string) => c.request("GET", "/api/org/trade-documents/stats", { org });
async function csv(c: Client, org: string) {
  const res = await t.app.inject({
    method: "GET",
    url: "/api/org/trade-documents/export",
    headers: { cookie: c.cookies, "x-org-id": org },
  });
  expect(res.statusCode).toBe(200);
  // 머리줄을 뺀 품목 줄
  return res.body.replace(/^\uFEFF/, "").trim().split(/\r?\n/).slice(1);
}

/** 원본을 확정한다(사진 한 장 포함) */
async function confirmedOriginal(c: Client, org: string, doc: TradeDocumentInput, photo: Buffer = PNG) {
  const d = await prepare(c, org, doc);
  const up = await c.request("POST", `/api/org/trade-documents/${d.body.id}/photos`, {
    org,
    body: { expectedVersion: d.body.version, dataBase64: photo.toString("base64") },
  });
  expect(up.status).toBe(200);
  const done = await confirm(c, org, up.body);
  expect(done.status).toBe(200);
  expect(done.body.state).toBe("confirmed");
  return done.body;
}
/** 정정 초안을 만들어 내용을 고치고 확정한다 */
async function correctTo(c: Client, org: string, originalId: string, doc: TradeDocumentInput, reason = "핸드크림 단가를 잘못 읽어 고침", extra: object = {}) {
  const draft = await correct(c, org, originalId);
  expect(draft.status).toBe(200);
  const edited = await prepare(c, org, doc, { documentId: draft.body.id, expectedVersion: draft.body.version });
  expect(edited.status).toBe(200);
  return confirm(c, org, edited.body, { correctionReason: reason, ...extra });
}

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, "admin");
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe("확정 거래명세서 정정", () => {
  it("원본 상세 → 정정 초안 → 정정 확정: 합계·건수·CSV 에 정정본 한 건만, 원본·사진·사유·이력은 남는다", async () => {
    const { owner, org } = await store("fix");
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    expect((await stats(owner, org)).body).toMatchObject({ count: 1, net: "29000" });

    // 정정 초안: 원본 내용을 복사하고 원본은 그대로 유효하다
    const draft = await correct(owner, org, a.id);
    expect(draft.body).toMatchObject({ state: "draft", version: 1, photos: [], correction: { of: { id: a.id, state: "confirmed" }, by: null } });
    expect(draft.body.document).toEqual(a.document);
    // 다시 누르면 같은 초안
    expect((await correct(owner, org, a.id)).body.id).toBe(draft.body.id);
    expect((await get(owner, org, a.id)).body).toMatchObject({ state: "confirmed", correction: { draftId: draft.body.id, by: null } });
    expect((await stats(owner, org)).body).toMatchObject({ count: 1, net: "29000" });

    // 내용을 고치고, 사유 없이는 확정하지 않는다
    const edited = await prepare(owner, org, doc, { documentId: draft.body.id, expectedVersion: 1 });
    const noReason = await confirm(owner, org, edited.body);
    expect(noReason.body.error.code).toBe("LEDGER_CORRECTION_REASON_REQUIRED");
    const shortReason = await confirm(owner, org, edited.body, { correctionReason: "틀림" });
    expect(shortReason.status).toBe(400);

    // 정정본 사진이 없으면 원본 사진을 근거로 보고(사진 없이 확정 확인 불필요), 원본은 중복으로 묻지 않는다
    const b = await confirm(owner, org, edited.body, { correctionReason: "핸드크림 단가를 잘못 읽어 고침" });
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ state: "confirmed", missingOriginalAcknowledged: false, correction: { of: { id: a.id, state: "duplicate" } } });

    // 원본: 내용·사진·이력 그대로, 집계에서만 빠지고 정정본과 사유를 가리킨다
    const after = await get(owner, org, a.id);
    expect(after.body).toMatchObject({
      state: "duplicate",
      duplicateOfId: b.body.id,
      duplicateReason: null,
      lineTotal: "29000",
      confirmedAt: a.confirmedAt,
      correction: { by: { id: b.body.id, state: "confirmed" }, draftId: null, reason: "핸드크림 단가를 잘못 읽어 고침" },
    });
    expect(after.body.document).toEqual(a.document);
    expect(after.body.photos).toEqual(a.photos);
    const photo = await t.app.inject({ method: "GET", url: `/api/org/trade-documents/${a.id}/photos/1`, headers: { cookie: owner.cookies, "x-org-id": org } });
    expect(photo.statusCode).toBe(200);
    const revs = await t.db.select().from(tradeDocumentRevisions).where(eq(tradeDocumentRevisions.documentId, a.id));
    expect(revs.length).toBeGreaterThanOrEqual(2);

    // 집계·건수·CSV: 34,000 한 건
    expect((await stats(owner, org)).body).toMatchObject({ count: 1, net: "34000", unknownAmount: 0 });
    const lines = await csv(owner, org);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.startsWith(b.body.id.slice(0, 8)))).toBe(true);
    expect(lines.join("\n")).toContain("10000");

    // 목록: 정정본·정정된 원본 표시 (화면 전용)
    const list = await owner.request("GET", "/api/org/trade-documents", { org });
    const byId = new Map(list.body.map((r: { id: string; correction: object }) => [r.id, r.correction]));
    expect(byId.get(a.id)).toEqual({ isCorrection: false, corrected: true });
    expect(byId.get(b.body.id)).toEqual({ isCorrection: true, corrected: false });

    // 정정된 원본은 다시 정정하지 않고, 정정본은 바로 고칠 수 없다(새 정정 초안으로)
    expect((await correct(owner, org, a.id)).body.error.code).toBe("LEDGER_NOT_CORRECTABLE");
    expect((await prepare(owner, org, doc, { documentId: b.body.id, expectedVersion: b.body.version })).body.error.code).toBe("LEDGER_NOT_DRAFT");

    // 감사 기록
    const logs = await t.db.select({ action: auditLogs.action, detail: auditLogs.detail }).from(auditLogs).where(eq(auditLogs.orgId, org));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["trade_document.correction_draft", "trade_document.correct"]));
    expect(logs.find((l) => l.action === "trade_document.correct")!.detail).toMatchObject({ correctedBy: b.body.id });
  });

  it("중복 탐지에 안 잡히는 원본도 명시한 연결로만 바꾼다 (새 초안이면 두 건이 모두 남는다)", async () => {
    const { owner, org } = await store("nodup");
    // 사업자번호 없음·문서번호 오독·사진 다름 → 중복 탐지는 못 찾는다
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    const plain = await prepare(owner, org, doc);
    const p = await t.app.inject({ method: "POST", url: `/api/org/trade-documents/${plain.body.id}/photos`, headers: { cookie: owner.cookies, "x-org-id": org }, payload: { expectedVersion: 1, dataBase64: Buffer.concat([PNG, Buffer.from([0])]).toString("base64") } });
    expect(p.statusCode).toBe(200);
    // 지금 방식(새 거래로 올림): 중복 검토 없이 확정되어 63,000 이 된다 → 날짜·내용으로 추정하지 않으므로 자동으로 고치지 않는다
    const wrongWay = await confirm(owner, org, JSON.parse(p.body));
    expect(wrongWay.body.state).toBe("confirmed");
    expect((await stats(owner, org)).body).toMatchObject({ count: 2, net: "63000" });
    expect((await get(owner, org, a.id)).body.state).toBe("confirmed");

    // 다른 매장에서 같은 일을 정정 흐름으로 하면 34,000 한 건
    const s2 = await store("nodup2");
    const a2 = await confirmedOriginal(s2.owner, s2.org, misread(real()));
    const b2 = await correctTo(s2.owner, s2.org, a2.id, real());
    expect(b2.status).toBe(200);
    expect((await stats(s2.owner, s2.org)).body).toMatchObject({ count: 1, net: "34000" });
  });

  it("연쇄 정정 A→B→C: 각 기록의 원본 연결이 남고 C 한 건만 집계된다", async () => {
    const { owner, org } = await store("chain");
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    const b = await correctTo(owner, org, a.id, { ...doc, statedLineTotal: "33000", rows: [doc.rows[0]!, { ...doc.rows[1]!, unitPrice: "9000", amount: "9000" }] }, "핸드크림 단가 1차 정정");
    const c = await correctTo(owner, org, b.body.id, doc, "핸드크림 단가 2차 정정");
    expect(c.status).toBe(200);
    // 앞선 원본 A 를 다시 정정하려 하면 막는다(최신 정정본에서)
    expect((await correct(owner, org, a.id)).body.error.code).toBe("LEDGER_NOT_CORRECTABLE");

    const [ga, gb, gc] = await Promise.all([a.id, b.body.id, c.body.id].map((id) => get(owner, org, id)));
    expect(ga!.body).toMatchObject({ state: "duplicate", duplicateOfId: b.body.id, correction: { of: null, by: { id: b.body.id } } });
    expect(gb!.body).toMatchObject({ state: "duplicate", duplicateOfId: c.body.id, duplicateReason: null, correction: { of: { id: a.id }, by: { id: c.body.id }, reason: "핸드크림 단가 2차 정정" } });
    expect(gc!.body).toMatchObject({ state: "confirmed", correction: { of: { id: b.body.id }, by: null } });
    expect((await stats(owner, org)).body).toMatchObject({ count: 1, net: "34000" });
    const lines = await csv(owner, org);
    expect(lines).toHaveLength(2); // C 의 두 줄만, 한 번
    expect(lines.every((l) => l.startsWith(c.body.id.slice(0, 8)))).toBe(true);
    // 목록도 상세와 같다: B 는 정정본이면서 정정됨(‘중복’ 아님), C 는 정정본, A 는 정정됨
    const list = await owner.request("GET", "/api/org/trade-documents", { org });
    const flag = new Map(list.body.map((r: { id: string; correction: object }) => [r.id, r.correction]));
    expect(flag.get(a.id)).toEqual({ isCorrection: false, corrected: true });
    expect(flag.get(b.body.id)).toEqual({ isCorrection: true, corrected: true });
    expect(flag.get(c.body.id)).toEqual({ isCorrection: true, corrected: false });
  });

  it("같은 원본을 동시에 정정 확정하면 하나만 성공한다", async () => {
    const { owner, org } = await store("race");
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    const d1 = await correct(owner, org, a.id);
    const e1 = await prepare(owner, org, doc, { documentId: d1.body.id, expectedVersion: 1 });
    // 정정 초안은 원본마다 하나. 두 번째 초안은 직접 넣어 만든다(옛 화면·동시 클릭 대비 확정 단계 방어 확인)
    const [raw] = await t.db.select().from(tradeDocuments).where(eq(tradeDocuments.id, e1.body.id));
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = raw!;
    const [d2] = await t.db.insert(tradeDocuments).values({ ...copy, version: 1 }).returning();
    const results = await Promise.all([
      confirm(owner, org, e1.body, { correctionReason: "동시 정정 하나" }),
      confirm(owner, org, { id: d2!.id, version: 1, revision: d2!.revision }, { correctionReason: "동시 정정 둘" }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.body.error?.code === "LEDGER_ORIGINAL_CHANGED")).toHaveLength(1);
    expect((await stats(owner, org)).body).toMatchObject({ count: 1, net: "34000" });
    // 동시에 정정 초안을 만들어도 하나
    const s2 = await store("race2");
    const a2 = await confirmedOriginal(s2.owner, s2.org, real());
    const drafts = await Promise.all([1, 2, 3].map(() => correct(s2.owner, s2.org, a2.id)));
    expect(new Set(drafts.map((d) => d.body.id)).size).toBe(1);
  });

  it("다른 매장·직원·초안·중복 기록은 정정할 수 없고, 정정본을 다른 기록의 중복으로 두지 않는다", async () => {
    const { owner, org } = await store("perm");
    const a = await confirmedOriginal(owner, org, real());
    const other = await store("perm-other");
    expect((await correct(other.owner, other.org, a.id)).status).toBe(404);

    const staff = await signUp(t, "perm-staff");
    const inv = await owner.request("POST", "/api/org/invitations", { org, body: { email: staff.email, role: "staff" } });
    const acc = await staff.request("POST", "/api/invitations/accept", { body: { token: inv.body.token } });
    await owner.request("POST", `/api/org/members/${acc.body.membershipId}/approve`, { org });
    expect((await correct(staff, org, a.id)).status).toBe(403);

    const draft = await prepare(owner, org, real());
    expect((await correct(owner, org, draft.body.id)).body.error.code).toBe("LEDGER_NOT_CORRECTABLE");

    // 정정본이 다른 확정 기록과 겹치면 '새 거래'로만 확정한다
    const doc = real();
    const x = await confirmedOriginal(owner, org, doc, Buffer.concat([PNG, Buffer.from([1])]));
    const d = await correct(owner, org, a.id);
    const edited = await prepare(owner, org, { ...doc, sellerName: doc.sellerName }, { documentId: d.body.id, expectedVersion: 1 });
    const review = await confirm(owner, org, edited.body, { correctionReason: "다른 명세서 내용으로 고침" });
    expect(review.body.error.code).toBe("LEDGER_DUPLICATE_REVIEW_REQUIRED");
    expect(review.body.error.details.duplicates.map((h: { id: string }) => h.id)).toEqual([x.id]);
    const same = await confirm(owner, org, edited.body, { correctionReason: "다른 명세서 내용으로 고침", duplicateResolution: { decision: "same_transaction", reason: "같은 거래로 보임" } });
    expect(same.body.error.code).toBe("LEDGER_CORRECTION_DUPLICATE");
    expect((await get(owner, org, a.id)).body.state).toBe("confirmed");

    // 정정 초안을 지워도 원본과 원본 사진은 그대로
    const del = await owner.request("POST", `/api/org/trade-documents/${d.body.id}/delete`, { org, body: { expectedVersion: edited.body.version } });
    expect(del.status).toBe(200);
    const kept = await get(owner, org, a.id);
    expect(kept.body).toMatchObject({ state: "confirmed", correction: { draftId: null } });
    expect(kept.body.photos).toHaveLength(1);
    const photos = await t.db.select().from(tradeDocumentPhotos).where(eq(tradeDocumentPhotos.documentId, a.id));
    expect(photos).toHaveLength(1);
  });

  it("중복 의심 뒤 '다른 거래'로 확정한 원본을 정정해도 앞선 판단 사유와 정정 사유가 각각 남는다", async () => {
    const { owner, org } = await store("reasons");
    const doc = real();
    // 내용이 같은 다른 기록 X 를 먼저 확정 → A 는 중복 의심, '다른 거래'로 사유와 함께 확정
    await confirmedOriginal(owner, org, misread(doc), Buffer.concat([PNG, Buffer.from([2])]));
    const d = await prepare(owner, org, misread(doc));
    const review = await confirm(owner, org, d.body, { acknowledgeMissingOriginal: true });
    expect(review.body.error.code).toBe("LEDGER_DUPLICATE_REVIEW_REQUIRED");
    const a = await confirm(owner, org, d.body, { acknowledgeMissingOriginal: true, duplicateResolution: { decision: "new", reason: "내용이 같은 별도 납품분" } });
    expect(a.body).toMatchObject({ state: "confirmed", duplicateReason: "내용이 같은 별도 납품분" });

    // 원본·X 와 내용이 다른 정정본이라 다시 중복 의심은 없다. 원본도 사진 없이 확정했으므로 확인을 받는다
    const b = await correctTo(owner, org, a.body.id, doc, "핸드크림 단가를 잘못 읽어 고침", { acknowledgeMissingOriginal: true });
    expect(b.status).toBe(200);
    const after = await get(owner, org, a.body.id);
    // 앞선 중복 판단 사유는 그대로, 정정 사유는 따로
    expect(after.body.duplicateReason).toBe("내용이 같은 별도 납품분");
    expect(after.body.correction.reason).toBe("핸드크림 단가를 잘못 읽어 고침");
    expect((await get(owner, org, b.body.id)).body.correction.of).toMatchObject({ id: a.body.id });
  });

  it("감사 기록이 730일 정리로 지워져도 A→B·B→C 정정 사유와 원본·사진·이력·연결·집계가 남는다", async () => {
    const { owner, org } = await store("keep");
    const other = await store("keep-other");
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    const b = await correctTo(owner, org, a.id, { ...doc, statedLineTotal: "33000", rows: [doc.rows[0]!, { ...doc.rows[1]!, unitPrice: "9000", amount: "9000" }] }, "핸드크림 단가 1차 정정");
    const c = await correctTo(owner, org, b.body.id, doc, "핸드크림 단가 2차 정정");
    expect(c.status).toBe(200);
    // 다른 매장 기록(정리 대상이 아님)
    await confirmedOriginal(other.owner, other.org, real(), Buffer.concat([PNG, Buffer.from([9])]));

    // 사유는 정정본 자기 칸에 (원본은 비어 있음)
    const stored = await t.db
      .select({ id: tradeDocuments.id, correctionReason: tradeDocuments.correctionReason, duplicateReason: tradeDocuments.duplicateReason })
      .from(tradeDocuments)
      .where(eq(tradeDocuments.orgId, org));
    const reasonOf = new Map(stored.map((r) => [r.id, r.correctionReason]));
    expect(reasonOf.get(a.id)).toBeNull();
    expect(reasonOf.get(b.body.id)).toBe("핸드크림 단가 1차 정정");
    expect(reasonOf.get(c.body.id)).toBe("핸드크림 단가 2차 정정");
    expect(stored.every((r) => r.duplicateReason === null)).toBe(true); // 판단 사유 칸은 쓰지 않는다

    const snapshot = async () => {
      const [ga, gb, gc] = await Promise.all([a.id, b.body.id, c.body.id].map((id) => get(owner, org, id)));
      const revs = await t.db.select({ id: tradeDocumentRevisions.documentId }).from(tradeDocumentRevisions).where(eq(tradeDocumentRevisions.documentId, a.id));
      const photo = await t.app.inject({ method: "GET", url: `/api/org/trade-documents/${a.id}/photos/1`, headers: { cookie: owner.cookies, "x-org-id": org } });
      return {
        a: { state: ga!.body.state, document: ga!.body.document, photos: ga!.body.photos, duplicateOfId: ga!.body.duplicateOfId, correction: ga!.body.correction },
        b: { state: gb!.body.state, document: gb!.body.document, duplicateOfId: gb!.body.duplicateOfId, correction: gb!.body.correction },
        c: { state: gc!.body.state, correction: gc!.body.correction },
        revisions: revs.length,
        photo: photo.statusCode,
        stats: (await stats(owner, org)).body,
        csv: await csv(owner, org),
      };
    };
    const before = await snapshot();
    expect(before.a.correction).toMatchObject({ by: { id: b.body.id }, reason: "핸드크림 단가 1차 정정" });
    expect(before.b.correction).toMatchObject({ of: { id: a.id }, by: { id: c.body.id }, reason: "핸드크림 단가 2차 정정" });
    expect(before.c.correction).toMatchObject({ of: { id: b.body.id }, by: null, reason: null });
    expect(before.stats).toMatchObject({ count: 1, net: "34000" });
    expect(before.csv).toHaveLength(2);
    expect(before.csv.every((l) => l.startsWith(c.body.id.slice(0, 8)))).toBe(true);
    expect(before.photo).toBe(200);

    // 이 매장의 감사 기록만 731일 전으로 옮긴 뒤 실제 정리 작업을 돌린다
    const auditCount = async (o: string) =>
      (await t.db.select({ n: sql<number>`count(*)::int` }).from(auditLogs).where(eq(auditLogs.orgId, o)))[0]!.n;
    const otherBefore = await auditCount(other.org);
    expect(await auditCount(org)).toBeGreaterThan(0);
    await t.db.update(auditLogs).set({ createdAt: sql`now() - interval '731 days'` }).where(eq(auditLogs.orgId, org));
    const res = await runRetention(t.db);
    expect(res.counts.auditLogs).toBeGreaterThan(0);
    expect(await auditCount(org)).toBe(0);
    expect(await auditCount(other.org)).toBe(otherBefore);

    // 정리 뒤에도 화면 응답이 정리 전과 같다(사유·원본·사진·이력·연결·집계·CSV)
    expect(await snapshot()).toEqual(before);
  });

  it("재고·판매 상품·발주·결제는 바뀌지 않는다", async () => {
    const { owner, org } = await store("effects");
    const doc = real();
    const a = await confirmedOriginal(owner, org, misread(doc));
    const count = async () => {
      const n = sql<number>`count(*)::int`;
      const [l] = await t.db.select({ n }).from(storeListings).where(eq(storeListings.storeOrgId, org));
      const [o] = await t.db.select({ n }).from(orders).where(eq(orders.storeOrgId, org));
      const [p] = await t.db.select({ n }).from(payments).where(eq(payments.orgId, org));
      const [s] = await t.db.select({ n }).from(storeStockSnapshots).where(eq(storeStockSnapshots.orgId, org));
      return [l!.n, o!.n, p!.n, s!.n];
    };
    const before = await count();
    expect((await correctTo(owner, org, a.id, doc)).status).toBe(200);
    expect(await count()).toEqual(before);
    const docs = await t.db.select({ id: tradeDocuments.id }).from(tradeDocuments).where(and(eq(tradeDocuments.orgId, org)));
    expect(docs).toHaveLength(2); // 원본을 지우지 않는다
  });
});
