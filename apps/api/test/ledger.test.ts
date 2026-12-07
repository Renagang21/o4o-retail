import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  inspectTradeDocument,
  normalizeGtin,
  tradeDocument,
  type TradeDocumentInput,
} from "@o4o-retail/shared";
import {
  activeOrg,
  createTestApp,
  makeAdmin,
  signUp,
  type Client,
} from "./helpers.js";

/**
 * 사진 거래장 수용시험 (IR 카메라 거래명세서, 약국 O4O "사진 거래장" 정책).
 * 불확실 값 보존 · 줄/합계 검산 · 판(version) 검증 · 중복 판단 · 멱등성 · 권한 · 확정 효과.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

function newGtin() {
  const body = `88${String(Math.floor(Math.random() * 1e10)).padStart(10, "0")}`;
  for (let d = 0; d < 10; d++) if (normalizeGtin(body + d)) return body + d;
  throw new Error("unreachable");
}

/** 1x1 PNG */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const sample = (
  over: Partial<TradeDocumentInput> = {},
): TradeDocumentInput => ({
  documentType: "purchase",
  sellerName: "예시 유통",
  sellerBusinessNumber: "123-45-67890",
  documentNumber: `INV-${randomUUID().slice(0, 6)}`,
  issuedOn: "2026-12-01",
  taxTreatment: "excluded",
  statedLineTotal: "34,000",
  rows: [
    {
      id: "r1",
      productName: "수분크림 50ml",
      barcode: newGtin(),
      quantity: "2",
      unit: "개",
      unitPrice: "12000",
      amount: "24000",
    },
    {
      id: "r2",
      productName: "핸드크림",
      quantity: "1",
      unit: "박스",
      unitPrice: "11000",
      amount: "10000",
      amountAdjustment: "-1000",
      adjustmentReason: "행사 할인",
    },
  ],
  ...over,
});

async function store(label: string) {
  const owner = await signUp(t, label);
  const org = await activeOrg(admin, owner, "store", `${label} 매장`);
  return { owner, org };
}
const prepare = (
  c: Client,
  org: string,
  document: TradeDocumentInput,
  extra: object = {},
) =>
  c.request("POST", "/api/org/trade-documents", {
    org,
    body: { requestId: randomUUID(), document, ...extra },
  });
const confirm = (
  c: Client,
  org: string,
  doc: { id: string; version: number; revision: string },
  extra: object = {},
) =>
  c.request("POST", `/api/org/trade-documents/${doc.id}/confirm`, {
    org,
    body: {
      expectedVersion: doc.version,
      expectedRevision: doc.revision,
      ...extra,
    },
  });
const upload = (
  c: Client,
  org: string,
  doc: { id: string; version: number },
  bytes: Buffer = PNG,
) =>
  c.request("POST", `/api/org/trade-documents/${doc.id}/photos`, {
    org,
    body: {
      expectedVersion: doc.version,
      dataBase64: bytes.toString("base64"),
    },
  });

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, "admin");
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe("거래명세서 검사 (계약)", () => {
  it("줄 금액·합계를 정확히 검산하고, 모르는 값으로 합계를 만들지 않는다", () => {
    const ok = inspectTradeDocument(tradeDocument.parse(sample()));
    expect(ok.issues).toEqual([]);
    expect(ok.lineTotal).toBe("34000");

    const decimals = inspectTradeDocument(
      tradeDocument.parse(
        sample({
          statedLineTotal: "3.3",
          rows: [
            {
              id: "a",
              productName: "x",
              quantity: "1.1",
              unit: "kg",
              unitPrice: "3",
              amount: "3.3",
            },
          ],
        }),
      ),
    );
    expect(decimals.issues).toEqual([]);

    const bad = inspectTradeDocument(
      tradeDocument.parse(
        sample({
          rows: [
            {
              id: "a",
              productName: "x",
              quantity: "2",
              unit: "개",
              unitPrice: "100",
              amount: "210",
            },
          ],
          statedLineTotal: "200",
        }),
      ),
    );
    expect(bad.issues.map((i) => i.code).sort()).toEqual([
      "LINE_AMOUNT_MISMATCH",
      "TOTAL_MISMATCH",
    ]);

    const unknown = inspectTradeDocument(
      tradeDocument.parse(
        sample({
          rows: [
            {
              id: "a",
              productName: "x",
              quantity: "2",
              unit: "개",
              amount: null,
            },
          ],
          unresolved: ["rows.a.amount"],
        }),
      ),
    );
    expect(unknown.lineTotal).toBeNull();
    expect(unknown.issues.map((i) => i.code)).toEqual(["REQUIRED"]);
    expect(unknown.issues.some((i) => i.code === "TOTAL_MISMATCH")).toBe(false);
  });

  it("필수 값 누락·조정 사유·수량 0·불확실 표시를 막고, 없는 경로·겹치는 줄 id 는 거부한다", () => {
    const d = tradeDocument.parse(
      sample({
        sellerName: null,
        unresolved: ["issuedOn", "rows.r1.manufacturer"],
        rows: [
          {
            id: "r1",
            productName: "x",
            quantity: "0",
            unit: "개",
            amount: "0",
          },
          {
            id: "r2",
            productName: "y",
            quantity: "1",
            unit: "개",
            amount: "5",
            amountAdjustment: "-1",
          },
        ],
        statedLineTotal: null,
      }),
    );
    const r = inspectTradeDocument(d);
    expect(r.issues.map((i) => `${i.code}:${i.path}`).sort()).toEqual([
      "ADJUSTMENT_REASON:rows.r2.adjustmentReason",
      "REQUIRED:sellerName",
      "UNRESOLVED:issuedOn",
      "ZERO_QUANTITY:rows.r1.quantity",
    ]);
    expect(r.warnings.map((w) => w.path)).toContain("rows.r1.manufacturer");

    expect(
      tradeDocument.safeParse(sample({ unresolved: ["rows.zz.amount"] }))
        .success,
    ).toBe(false);
    expect(
      tradeDocument.safeParse(sample({ rows: [{ id: "a" }, { id: "a" }] }))
        .success,
    ).toBe(false);
    expect(tradeDocument.safeParse({ ...sample(), extra: 1 }).success).toBe(
      false,
    );
  });
});

describe("초안 → 확정", () => {
  it("판이 바뀌면 확정·수정을 거부하고, 원본 사진이 없으면 확인을 받는다", async () => {
    const { owner, org } = await store("ledger");
    const created = await prepare(owner, org, sample());
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      state: "draft",
      version: 1,
      sellerName: "예시 유통",
      lineTotal: "34000",
    });
    expect(created.body.document.sellerBusinessNumber).toBe("1234567890");
    const v1 = created.body;

    // 고치기: expectedVersion 필수
    const noVersion = await prepare(owner, org, sample(), {
      documentId: v1.id,
    });
    expect(noVersion.body.error.code).toBe("LEDGER_CONFLICT");
    const edited = await prepare(
      owner,
      org,
      { ...v1.document, sellerName: "예시 유통(주)" },
      { documentId: v1.id, expectedVersion: 1 },
    );
    expect(edited.body).toMatchObject({
      version: 2,
      sellerName: "예시 유통(주)",
    });

    // 옛 판으로 확정 시도 → 거부
    expect((await confirm(owner, org, v1)).body.error.code).toBe(
      "LEDGER_CONFLICT",
    );
    // 버전은 맞지만 revision 이 다르면 거부
    expect(
      (await confirm(owner, org, { ...edited.body, revision: v1.revision }))
        .body.error.code,
    ).toBe("LEDGER_CONFLICT");

    const noPhoto = await confirm(owner, org, edited.body);
    expect(noPhoto.status).toBe(400);
    expect(noPhoto.body.error.code).toBe("LEDGER_ORIGINAL_MISSING");

    // 사진을 붙이면 판이 바뀐다
    const withPhoto = await upload(owner, org, edited.body);
    expect(withPhoto.status).toBe(200);
    expect(withPhoto.body).toMatchObject({
      version: 3,
      photos: [{ page: 1, mimeType: "image/png", size: PNG.length }],
    });
    expect(withPhoto.body.revision).not.toBe(edited.body.revision);
    const photo = await t.app.inject({
      method: "GET",
      url: `/api/org/trade-documents/${v1.id}/photos/1`,
      headers: { cookie: owner.cookies, "x-org-id": org },
    });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/png");
    expect(photo.headers["x-content-type-options"]).toBe("nosniff");

    const done = await confirm(owner, org, withPhoto.body);
    expect(done.status).toBe(200);
    expect(done.body.state).toBe("confirmed");
    // 줄의 상품명·바코드는 미검수 상품으로 등록 요청되고 연결된다(가격은 넘기지 않음)
    expect(Object.keys(done.body.links).sort()).toEqual(["r1", "r2"]);
    const product = await owner.request(
      "GET",
      `/api/products/${done.body.links.r1}`,
      { org },
    );
    expect(product.body).toMatchObject({
      name: "수분크림 50ml",
      barcode: v1.document.rows[0].barcode,
      status: "unverified",
    });

    // 확정 후에는 고치거나 지울 수 없다
    expect(
      (
        await prepare(owner, org, sample(), {
          documentId: v1.id,
          expectedVersion: 3,
        })
      ).body.error.code,
    ).toBe("LEDGER_NOT_DRAFT");
    expect((await upload(owner, org, done.body)).body.error.code).toBe(
      "LEDGER_NOT_DRAFT",
    );
    expect(
      (
        await owner.request(
          "POST",
          `/api/org/trade-documents/${v1.id}/delete`,
          { org, body: { expectedVersion: 3 } },
        )
      ).status,
    ).toBe(409);
  });

  it("확인이 필요한 항목이 있으면 확정하지 않고 항목을 돌려준다", async () => {
    const { owner, org } = await store("ledger");
    const d = await prepare(
      owner,
      org,
      sample({ issuedOn: null, unresolved: ["issuedOn"] }),
    );
    const res = await confirm(owner, org, d.body, {
      acknowledgeMissingOriginal: true,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("LEDGER_NOT_CONFIRMABLE");
    expect(res.body.error.details.issues).toEqual([
      expect.objectContaining({ path: "issuedOn" }),
    ]);
  });

  it("사진이 아니거나 너무 크면 거부한다", async () => {
    const { owner, org } = await store("ledger");
    const d = await prepare(owner, org, sample());
    expect(
      (
        await upload(
          owner,
          org,
          d.body,
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        )
      ).body.error.code,
    ).toBe("PHOTO_TYPE");
    const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    expect((await upload(owner, org, d.body, big)).body.error.code).toBe(
      "PHOTO_TOO_LARGE",
    );
  });
});

describe("중복 판단", () => {
  it("같은 사진·문서번호·내용은 사람이 판단하기 전까지 확정하지 않는다", async () => {
    const { owner, org } = await store("dup");
    const base = sample();
    const first = await upload(
      owner,
      org,
      (await prepare(owner, org, base)).body,
    );
    expect((await confirm(owner, org, first.body)).body.state).toBe(
      "confirmed",
    );

    // 같은 사진을 다시 올린 다른 문서
    const again = await upload(
      owner,
      org,
      (await prepare(owner, org, sample())).body,
    );
    const blocked = await confirm(owner, org, again.body);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("LEDGER_DUPLICATE_REVIEW_REQUIRED");
    expect(blocked.body.error.details.duplicates[0]).toMatchObject({
      id: first.body.id,
      matchedBy: ["photo"],
    });

    // 사유가 짧으면 거부, 같은 거래로 판단하면 duplicate 로 남고 상품 요청은 하지 않는다
    expect(
      (
        await confirm(owner, org, again.body, {
          duplicateResolution: { decision: "same_transaction", reason: "중복" },
        })
      ).status,
    ).toBe(400);
    const dup = await confirm(owner, org, again.body, {
      duplicateResolution: {
        decision: "same_transaction",
        reason: "같은 명세서를 두 번 찍음",
      },
    });
    expect(dup.body).toMatchObject({
      state: "duplicate",
      duplicateOfId: first.body.id,
      links: null,
    });

    // 문서번호가 같은 문서(사진 없음) → 새 거래로 판단하면 확정
    const sameNo = await prepare(owner, org, {
      ...base,
      rows: [
        {
          id: "x",
          productName: "다른 상품",
          quantity: "1",
          unit: "개",
          amount: "34000",
        },
      ],
    });
    const b2 = await confirm(owner, org, sameNo.body, {
      acknowledgeMissingOriginal: true,
    });
    expect(b2.body.error.details.duplicates[0].matchedBy).toEqual(["document"]);
    const ok = await confirm(owner, org, sameNo.body, {
      acknowledgeMissingOriginal: true,
      duplicateResolution: {
        decision: "new",
        reason: "같은 번호로 다시 발행된 별도 납품",
      },
    });
    expect(ok.body.state).toBe("confirmed");

    // 다른 매장의 기록과는 비교하지 않는다
    const other = await store("dup2");
    const o = await upload(
      other.owner,
      other.org,
      (await prepare(other.owner, other.org, base)).body,
    );
    expect((await confirm(other.owner, other.org, o.body)).body.state).toBe(
      "confirmed",
    );
  });
});

describe("멱등성·동시성·권한", () => {
  it("같은 requestId 재전송은 같은 기록, 내용이 다르면 거부", async () => {
    const { owner, org } = await store("idem");
    const requestId = randomUUID();
    const doc = sample();
    const a = await owner.request("POST", "/api/org/trade-documents", {
      org,
      body: { requestId, document: doc },
    });
    const b = await owner.request("POST", "/api/org/trade-documents", {
      org,
      body: { requestId, document: doc },
    });
    expect(b.body).toMatchObject({ id: a.body.id, replayed: true, version: 1 });
    const c = await owner.request("POST", "/api/org/trade-documents", {
      org,
      body: { requestId, document: { ...doc, sellerName: "다른" } },
    });
    expect(c.body.error.code).toBe("REQUEST_ID_REUSED");

    // 같은 판을 동시에 고치면 하나만 성공
    const edits = await Promise.all(
      ["갑", "을", "병"].map((n) =>
        prepare(
          owner,
          org,
          { ...doc, sellerName: n },
          { documentId: a.body.id, expectedVersion: 1 },
        ),
      ),
    );
    expect(edits.filter((e) => e.status === 200)).toHaveLength(1);
    expect(
      edits.filter((e) => e.body.error?.code === "LEDGER_CONFLICT"),
    ).toHaveLength(2);
  });

  it("직원·다른 매장·공급자는 거래장을 볼 수 없다", async () => {
    const { owner, org } = await store("perm");
    const d = await prepare(owner, org, sample());
    const staff = await signUp(t, "staff");
    const inv = await owner.request("POST", "/api/org/invitations", {
      org,
      body: { email: staff.email, role: "staff" },
    });
    const acc = await staff.request("POST", "/api/invitations/accept", {
      body: { token: inv.body.token },
    });
    await owner.request(
      "POST",
      `/api/org/members/${acc.body.membershipId}/approve`,
      { org },
    );
    expect(
      (await staff.request("GET", "/api/org/trade-documents", { org })).status,
    ).toBe(403);

    const other = await store("perm2");
    expect(
      (
        await other.owner.request(
          "GET",
          `/api/org/trade-documents/${d.body.id}`,
          { org: other.org },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await other.owner.request(
          "GET",
          `/api/org/trade-documents/${d.body.id}/photos/1`,
          { org: other.org },
        )
      ).status,
    ).toBe(404);

    const sup = await signUp(t, "supplier");
    const supOrg = await activeOrg(admin, sup, "supplier", "공급자");
    expect(
      (await sup.request("GET", "/api/org/trade-documents", { org: supOrg }))
        .status,
    ).toBe(403);
  });
});

describe("통계", () => {
  it("확정 기록만 코드로 합산하고 반품은 뺀다", async () => {
    const { owner, org } = await store("stats");
    const mk = async (over: Partial<TradeDocumentInput>) => {
      const d = await prepare(owner, org, sample(over));
      return confirm(owner, org, d.body, { acknowledgeMissingOriginal: true });
    };
    await mk({ sellerName: "가 유통", issuedOn: "2026-11-03" });
    await mk({ sellerName: "가 유통", issuedOn: "2026-12-02" });
    await mk({
      sellerName: "가 유통",
      documentType: "return",
      issuedOn: "2026-12-05",
      statedLineTotal: "12000",
      rows: [
        {
          id: "r",
          productName: "수분크림 50ml",
          quantity: "1",
          unit: "개",
          unitPrice: "12000",
          amount: "12000",
        },
      ],
    });
    await prepare(owner, org, sample({ sellerName: "초안만" })); // 초안은 합산하지 않음
    const s = await owner.request(
      "GET",
      "/api/org/trade-documents/stats?from=2026-11-01&to=2026-12-31",
      { org },
    );
    expect(s.body).toMatchObject({ count: 3, net: "56000", unknownAmount: 0 });
    expect(s.body.bySeller).toEqual([
      { sellerName: "가 유통", count: 3, net: "56000" },
    ]);
    expect(s.body.byMonth).toEqual([
      { month: "2026-11", count: 1, net: "34000" },
      { month: "2026-12", count: 2, net: "22000" },
    ]);
    const dec = await owner.request(
      "GET",
      "/api/org/trade-documents?state=confirmed&from=2026-12-01",
      { org },
    );
    expect(dec.body).toHaveLength(2);
  });
});
