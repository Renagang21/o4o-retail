import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrationsFolder } from "../src/db/migrate.js";

/**
 * 0048 → 0049(정정 연결·정정 사유 칸) 적용 때 기존 거래장 자료가 그대로 남는지 따로 만든 빈 DB 에서 확인한다.
 * 시험 서버 안에 임시 DB 를 만들고 끝나면 지운다(가상 자료만).
 */

const base = process.env.TEST_DATABASE_URL ?? "postgres://retail:retail@localhost:5432/retail_test";
const dbName = `retail_mig0049_${randomUUID().slice(0, 8)}`;
const url = (() => {
  const u = new URL(base);
  u.pathname = `/${dbName}`;
  return u.toString();
})();
let dir = "";

async function admin<T>(fn: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString: base });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
async function migrateTo(folder: string) {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

beforeAll(async () => {
  await admin((c) => c.query(`create database "${dbName}"`));
  // 0048 까지만 든 마이그레이션 폴더
  dir = mkdtempSync(join(tmpdir(), "mig0049-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  expect(journal.entries.some((e) => e.tag === "0049_ledger_corrects")).toBe(true);
  journal.entries = journal.entries.filter((e) => e.tag < "0049");
  writeFileSync(journalPath, JSON.stringify(journal));
});
afterAll(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  await admin((c) => c.query(`drop database if exists "${dbName}" with (force)`));
});

describe("마이그레이션 0049", () => {
  it("0048 자료(확정·중복 판단·초안·판 이력·사진)를 그대로 두고 빈 정정 칸만 더한다", async () => {
    await migrateTo(dir);
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try {
      const userId = `u-${randomUUID()}`;
      await c.query(`insert into auth_user (id, name, email) values ($1, '가상 사용자', $2)`, [userId, `${userId}@example.test`]);
      const { rows: [org] } = await c.query(`insert into organizations (kind, name, status, created_by) values ('store', '가상 매장', 'active', $1) returning id`, [userId]);
      const doc = { documentType: "purchase", sellerName: "가상 유통", rows: [{ id: "r1", productName: "가상 상품", quantity: "1", unit: "개", unitPrice: "1000", amount: "1000" }], unresolved: [] };
      const insert = (state: string, extra: string) =>
        c.query(
          `insert into trade_documents (org_id, state, revision, document, document_type, seller_name, issued_on, line_total, content_fingerprint, channel, created_by, updated_by, duplicate_reason, confirmed_at)
           values ($1, $2, $3, $4, 'purchase', '가상 유통', '2026-12-01', 1000, 'fp', 'web', $5, $5, $6, ${state === "draft" ? "null" : "now()"}) returning id`,
          [org.id, state, "a".repeat(64), JSON.stringify(doc), userId, extra || null],
        );
      const { rows: [confirmed] } = await insert("confirmed", "같은 날 따로 받은 납품분");
      const { rows: [draft] } = await insert("draft", "");
      await c.query(`update trade_documents set state = 'duplicate', duplicate_of_id = $1, duplicate_reason = '같은 거래' where id = $2`, [confirmed.id, draft.id]);
      await c.query(`insert into trade_document_revisions (document_id, version, revision, document, photo_hashes, channel, created_by) values ($1, 1, $2, $3, '{}', 'web', $4)`, [confirmed.id, "a".repeat(64), JSON.stringify(doc), userId]);
      await c.query(`insert into trade_document_photos (document_id, org_id, page, sha256, mime_type, size, bytes, created_by) values ($1, $2, 1, 'h', 'image/png', 1, '\\x00', $3)`, [confirmed.id, org.id, userId]);
      const snapshot = async () =>
        (await c.query(`select to_jsonb(t) - 'corrects_id' - 'correction_reason' as row from trade_documents t where org_id = $1 order by id`, [org.id])).rows.map((r) => r.row);
      const counts = async () => (await c.query(`select (select count(*) from trade_document_revisions where document_id = $1)::int as revs, (select count(*) from trade_document_photos where document_id = $1)::int as photos`, [confirmed.id])).rows[0];
      const before = await snapshot();
      const beforeCounts = await counts();

      await migrateTo(migrationsFolder);
      expect(await snapshot()).toEqual(before);
      expect(await counts()).toEqual(beforeCounts);
      const added = (await c.query(`select corrects_id, correction_reason from trade_documents where org_id = $1`, [org.id])).rows;
      expect(added).toEqual([
        { corrects_id: null, correction_reason: null },
        { corrects_id: null, correction_reason: null },
      ]);
      const cols = (await c.query(`select column_name, is_nullable, data_type from information_schema.columns where table_name = 'trade_documents' and column_name in ('corrects_id', 'correction_reason') order by column_name`)).rows;
      expect(cols).toEqual([
        { column_name: "correction_reason", is_nullable: "YES", data_type: "text" },
        { column_name: "corrects_id", is_nullable: "YES", data_type: "uuid" },
      ]);
    } finally {
      await c.end();
    }
  });
});
