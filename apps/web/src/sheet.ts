import { EXCEL_MAX_ROWS } from "@o4o-retail/shared";

/*
 * 엑셀·CSV 는 브라우저 안에서만 읽는다. 원본 파일은 서버로 보내지 않고,
 * 화면에서 고른 열의 값만 업무 API 로 보낸다 (약국 O4O 정책 계승).
 */

export type Cell = string | number | boolean | null;
export interface SheetFile {
  fileName: string;
  /** 머리줄 아래 자료 줄. 각 줄의 row 는 엑셀의 실제 줄 번호(1부터) */
  rows: { row: number; cells: Cell[] }[];
  header: string[];
  headerRow: number;
  truncated: boolean;
  /** 매장 PC 에서 읽은 표면 그 업무 id */
  pcJobId?: string;
}

const toCell = (v: unknown): Cell => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = String(v).trim();
  return s === "" ? null : s;
};

async function readGrid(file: File): Promise<Cell[][]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const { default: Papa } = await import("papaparse");
    // 한국 엑셀이 저장한 CSV 는 CP949 인 경우가 많다. UTF-8 로 깨지면 EUC-KR 로 다시 읽는다.
    const buf = await file.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("euc-kr").decode(buf);
    const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), {
      skipEmptyLines: false,
    });
    return parsed.data.map((r) => r.map(toCell));
  }
  if (lower.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = await readSheet(file);
    return data.map((r) => r.map(toCell));
  }
  throw new Error(
    'xlsx 또는 csv 파일만 읽을 수 있습니다. .xls 파일은 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 바꿔 주세요.',
  );
}

/**
 * 머리줄 찾기: 앞 20줄 중 알려진 열 이름이 가장 많이 맞는 줄.
 * 하나도 맞지 않으면 첫 번째 비지 않은 줄을 머리줄로 본다.
 */
function findHeader(grid: Cell[][], labels: RegExp[]) {
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < Math.min(grid.length, 20); i++) {
    const cells = grid[i]!.map((c) => (c == null ? "" : String(c)));
    const score = labels.filter((re) => cells.some((c) => re.test(c))).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  if (best >= 0) return best;
  return Math.max(
    0,
    grid.findIndex((r) => r.some((c) => c != null)),
  );
}

export async function readSpreadsheet(
  file: File,
  labels: RegExp[],
): Promise<SheetFile> {
  const grid = await readGrid(file);
  const h = findHeader(grid, labels);
  const width = Math.max(0, ...grid.slice(h, h + 50).map((r) => r.length));
  const header = Array.from({ length: width }, (_, i) => {
    const v = grid[h]?.[i];
    return v == null ? `${columnLetter(i)}열` : String(v);
  });
  const body = grid
    .slice(h + 1)
    .map((cells, i) => ({ row: h + 2 + i, cells }))
    .filter((r) => r.cells.some((c) => c != null));
  return {
    fileName: file.name,
    header,
    headerRow: h + 1,
    rows: body.slice(0, EXCEL_MAX_ROWS),
    truncated: body.length > EXCEL_MAX_ROWS,
  };
}

export function columnLetter(i: number) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 머리줄에서 열 이름이 맞는 첫 열 (없으면 -1) */
export const guessColumn = (header: string[], re: RegExp) =>
  header.findIndex((h) => re.test(h));

/** 바코드 칸: 엑셀이 숫자로 바꾼 값(지수 표기 포함)을 숫자 글자로 되돌린다 */
export function barcodeText(c: Cell): string | undefined {
  if (c == null) return undefined;
  if (typeof c === "number")
    return Number.isSafeInteger(c)
      ? String(c)
      : c.toLocaleString("fullwide", { useGrouping: false });
  return String(c).trim() || undefined;
}

export const textOf = (c: Cell) =>
  c == null ? undefined : String(c).trim() || undefined;

export function chunk<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

export function download(
  fileName: string,
  text: string,
  type = "text/plain;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const LABELS = {
  barcode: /바코드|barcode|gtin|ean|upc/i,
  name: /상품\s*명|품명|제품\s*명|상품\s*이름|^name$|product/i,
  brand: /브랜드|제조사|brand|maker/i,
  supplierCode: /공급.*코드|자사.*코드|품번|sku|item\s*code/i,
  supplyPriceWon: /공급\s*가|단가|납품\s*가|원가|price/i,
  stock: /재고|수량|stock|qty/i,
  category: /분류|카테고리|category/i,
  spec: /규격|용량|중량|입수|spec/i,
  taxType: /과세|면세|세금|tax/i,
  day: /날짜|일자|판매일|기준일|date/i,
  qty: /수량|판매량|재고|qty|quantity/i,
  amount: /금액|매출|판매액|amount|sales/i,
};

/** 받는 화면: excel(취급상품 정리) | sales(판매·재고 수집) */
export type PcSheetTarget = "excel" | "sales";
const pcSheetKey = (target: PcSheetTarget) => `o4o:pc-sheet:${target}`;
/** 매장 PC 에서 읽은 표를 엑셀 화면으로 넘긴다 (이 탭 안에서만, 한 번만 읽힌다) */
export function handOffPcSheet(fileName: string, header: Cell[], rows: Cell[][], truncated: boolean, target: PcSheetTarget = "excel", pcJobId?: string) {
  const sheet: SheetFile = {
    fileName,
    header: header.map((h) => String(h ?? "")),
    headerRow: 1,
    rows: rows.map((cells, i) => ({ row: i + 2, cells })),
    truncated,
    ...(pcJobId ? { pcJobId } : {}),
  };
  sessionStorage.setItem(pcSheetKey(target), JSON.stringify(sheet));
}
export function takePcSheet(target: PcSheetTarget = "excel"): SheetFile | null {
  const raw = sessionStorage.getItem(pcSheetKey(target));
  if (!raw) return null;
  sessionStorage.removeItem(pcSheetKey(target));
  try {
    return JSON.parse(raw) as SheetFile;
  } catch {
    return null;
  }
}
