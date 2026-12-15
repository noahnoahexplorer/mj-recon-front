/**
 * Parse the CS DO listing exports (.xlsx). Two layouts are read; the header row is auto-detected and the
 * column order does not matter.
 *
 * 1. 'Issue DO Listing': one row per bill line.
 *      No. | Document No. | Member Code | Name | Trxn Date | Product Code | Product Name |
 *      QTY Ordered | QTY Delivered | QTY Left | FOC QTY Ordered | FOC QTY Delivered | FOC QTY Left |
 *      Delivery Status   (+ optional 'DO No.' if the export can include it)
 *    QTY Ordered is intentionally ignored. "Document No." holds the bill numbers (RN / CB), not the per-visit
 *    DO numbers CS writes on the appointment. That is why the recon matches by customer + product + date.
 *    This path is the port of the bot's Python reader: keep it as it is.
 *
 * 2. 'DOListing' (December 2026 onwards; not in the bot): one row per DO, a further row per extra product.
 *      No. | Trx | DO No. | Ref No | Buyer Code | Buyer Name | Product | QTY Issue | Trxn Date | Remark |
 *      Status | Printed
 *    "Product" holds the code and the name in one cell ("• HP1016 -\n ANTIOXIDANT IV"). "Ref No" is the bill
 *    (kept as `docNo`), "DO No." the DO itself (`doNo`), "QTY Issue" what that DO delivered (there is no
 *    quantity left), "Trxn Date" the DO's date. A bill has one DO per visit, so a line is identified by its
 *    DO number, not by the bill. "Remark" is not read: CS pastes bookings into it, NRIC and phone included.
 */
import type { IsoDate } from "./dates";
import { pyFloat, pyStrip, re, reEscape } from "./pyre";
import { cleanSpaces, nameKey, parseAnyDate } from "./textnorm";
import { loadWorkbook, pyStr, type Cell, type SheetData, type WorkbookData } from "./xlsx";

type HeaderField =
  | "foc_delivered" | "foc_left" | "foc_ordered" | "qty_delivered" | "qty_left" | "qty_ordered"
  | "do_no" | "doc_no" | "member_code" | "product_code" | "product_name" | "product" | "trxn_date" | "status"
  | "name";

// Most specific first: "foc qty delivered" must win over "qty delivered".
const HEADER_SYNONYMS: Array<[HeaderField, string[]]> = [
  ["foc_delivered", ["foc qty delivered", "foc delivered"]],
  ["foc_left", ["foc qty left", "foc left", "foc balance"]],
  ["foc_ordered", ["foc qty ordered", "foc ordered"]],
  ["qty_delivered", ["qty delivered", "delivered qty", "quantity delivered", "delivered", "qty issue", "qty issued", "issue qty", "issued qty"]],
  ["qty_left", ["qty left", "balance qty", "qty balance", "outstanding qty", "qty outstanding"]],
  ["qty_ordered", ["qty ordered", "ordered qty", "quantity ordered"]],
  ["do_no", ["do no", "do number", "delivery order no", "delivery order", "do doc no"]],
  ["doc_no", ["document no", "doc no", "document number", "bill no", "invoice no", "reference no", "ref no"]],
  ["member_code", ["member code", "member id", "customer code", "member no", "buyer code"]],
  ["product_code", ["product code", "item code", "sku"]],
  ["product_name", ["product name", "item name", "product description", "description"]],
  // The per-DO export: code and name in one cell. After the two above, so it never takes their columns.
  ["product", ["product"]],
  ["trxn_date", ["trxn date", "transaction date", "doc date", "document date", "date"]],
  ["status", ["delivery status", "status"]],
  ["name", ["name", "customer name", "member name", "buyer name"]],
];

export interface DoLine {
  /** Bill number (RN / CB), upper-cased. */
  docNo: string;
  memberCode: string;
  customerName: string;
  /** `nameKey(customerName)` */
  customerKey: string;
  /** The bill's date. The export has no per-delivery date. */
  trxnDate: IsoDate;
  productCode: string | null;
  productName: string | null;
  qtyDelivered: number;
  qtyLeft: number;
  focDelivered: number;
  focLeft: number;
  deliveryStatus: string;
  /** Only when the export has a 'DO No.' column. */
  doNo: string | null;
  /**
   * Stable identity of the line across uploads: `<doc no>|<product code or ->|<nth such line in the doc>`.
   * In the per-DO export the document is the DO: `<DO no>|<product code or ->|<nth such line in the DO>`.
   */
  lineKey: string;
  /** Excel row number. */
  row: number;
}

export interface DoListing {
  lines: DoLine[];
  warnings: string[];
  /** Excel row number of the header row. */
  headerRow: number | null;
  title: string;
  /** True for the per-DO export ('DOListing'): one row per DO, identified by its DO number. */
  perDo: boolean;
  /** Bills in the file; DOs in the per-DO export. */
  docCount: number;
  dateMin: IsoDate | null;
  dateMax: IsoDate | null;
}

function normHeader(v: Cell): string {
  let s = v !== null ? cleanSpaces(pyStr(v)).toLowerCase() : "";
  s = s.replaceAll(".", " ").replaceAll("_", " ");
  return cleanSpaces(s);
}

function mapHeaders(row: Cell[]): Map<HeaderField, number> {
  const cells = row.map(normHeader);
  const mapping = new Map<HeaderField, number>();
  const used = new Set<number>();
  for (const [field, synonyms] of HEADER_SYNONYMS) {
    let idx: number | null = null;
    for (const syn of synonyms) {
      // exact first
      const i = cells.findIndex((c, ci) => !used.has(ci) && c === syn);
      if (i >= 0) {
        idx = i;
        break;
      }
    }
    if (idx === null) {
      for (const syn of synonyms) {
        const word = re(String.raw`\b` + reEscape(syn) + String.raw`\b`);
        const i = cells.findIndex((c, ci) => !used.has(ci) && c !== "" && word.test(c));
        if (i >= 0) {
          idx = i;
          break;
        }
      }
    }
    if (idx !== null) {
      mapping.set(field, idx);
      used.add(idx);
    }
  }
  return mapping;
}

function num(v: Cell): number {
  if (v === null || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  return pyFloat(pyStr(v).replaceAll(",", "")) ?? 0;
}

function findHeader(rows: Cell[][]): [number | null, Map<HeaderField, number>] {
  const limit = Math.min(rows.length, 20);
  for (let i = 0; i < limit; i += 1) {
    const mapping = mapHeaders(rows[i]);
    if (mapping.has("doc_no") && (mapping.has("product_code") || mapping.has("product_name")) && mapping.has("trxn_date")) {
      return [i, mapping];
    }
    if (isPerDo(mapping) && mapping.has("trxn_date")) return [i, mapping];
  }
  return [null, new Map()];
}

/** The per-DO export: a 'DO No.' column, and the product code and name together in one 'Product' column. */
function isPerDo(mapping: Map<HeaderField, number>): boolean {
  return mapping.has("do_no") && mapping.has("product") && !mapping.has("product_code") && !mapping.has("product_name");
}

/** "• HP1016 -\n        ANTIOXIDANT IV" -> ["HP1016", "ANTIOXIDANT IV"]. Text without a code is kept as the name. */
export function splitProduct(value: string): [string | null, string | null] {
  const s = pyStrip(pyStrip(value).replace(/^[•·▪◦*]+/u, ""));
  if (!s) return [null, null];
  const m = /^(\S+?)\s*-(?:\s+([\s\S]*))?$/u.exec(s);
  if (!m) return [null, cleanSpaces(s) || null];
  return [m[1].toUpperCase(), cleanSpaces(m[2] ?? "") || null];
}

/** Python's `str(value or "")`: empty for an empty cell, "", 0 and False. */
function text(v: Cell): string {
  return v === null || v === "" || v === 0 || v === false ? "" : pyStr(v);
}

function cellDate(v: Cell): IsoDate | null {
  if (v === null) return null;
  if (typeof v === "object") return v.date;
  return parseAnyDate(pyStr(v));
}

/** Parse the DO listing from sheet grids (the first sheet with a recognisable header row is used). */
export function parseDoSheets(sheets: SheetData[]): DoListing {
  const out: DoListing = {
    lines: [], warnings: [], headerRow: null, title: "", perDo: false, docCount: 0, dateMin: null, dateMax: null,
  };
  let ws: SheetData | null = null;
  let headerIdx: number | null = null;
  let mapping = new Map<HeaderField, number>();
  for (const candidate of sheets) {
    [headerIdx, mapping] = findHeader(candidate.rows);
    if (headerIdx !== null) {
      ws = candidate;
      break;
    }
  }
  if (ws === null || headerIdx === null) {
    out.warnings.push("No header row with 'Document No.', 'Trxn Date' and 'Product Code' found.");
    return out;
  }
  const rows = ws.rows;
  out.headerRow = headerIdx + 1;
  const first = rows.length > 0 && rows[0].length > 0 ? rows[0][0] : null;
  out.title = first !== null && first !== "" && first !== 0 && first !== false ? cleanSpaces(pyStr(first)) : ws.title;

  const cell = (row: Cell[], key: HeaderField): Cell => {
    const i = mapping.get(key);
    return i !== undefined && i < row.length ? row[i] : null;
  };

  if (isPerDo(mapping)) {
    out.perDo = true;
    parsePerDoRows(rows, headerIdx, cell, out);
    return finish(out);
  }

  let last: { docNo: string; memberCode: string; name: string; trxnDate: IsoDate | null } = {
    docNo: "", memberCode: "", name: "", trxnDate: null,
  };
  const occurrences = new Map<string, number>();
  for (let rIdx = headerIdx + 1; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx];
    if (!row.some((v) => v !== null && pyStrip(pyStr(v)) !== "")) continue;
    let docNo = cleanSpaces(text(cell(row, "doc_no"))).toUpperCase();
    const productCode = cleanSpaces(text(cell(row, "product_code"))).toUpperCase() || null;
    const productName = cleanSpaces(text(cell(row, "product_name"))) || null;
    if (!docNo && !productCode) continue;
    let member: string;
    let name: string;
    let tdate: IsoDate | null;
    if (!docNo) {
      // Continuation row of the bill above: only the product columns are filled in.
      docNo = last.docNo;
      member = last.memberCode;
      name = last.name;
      tdate = last.trxnDate;
    } else {
      member = cleanSpaces(text(cell(row, "member_code"))).toUpperCase();
      name = cleanSpaces(text(cell(row, "name")));
      tdate = cellDate(cell(row, "trxn_date"));
      if (docNo === last.docNo) {
        member = member || last.memberCode;
        name = name || last.name;
        tdate = tdate || last.trxnDate;
      }
    }
    if (!docNo || tdate === null) {
      out.warnings.push(`Row ${rIdx + 1}: missing document no. or date - skipped.`);
      continue;
    }
    last = { docNo, memberCode: member, name, trxnDate: tdate };
    const k = `${docNo}|${productCode || "-"}`;
    const n = (occurrences.get(k) ?? 0) + 1;
    occurrences.set(k, n);
    const doNoVal = cell(row, "do_no");
    out.lines.push({
      docNo,
      memberCode: member,
      customerName: name,
      customerKey: nameKey(name),
      trxnDate: tdate,
      productCode,
      productName,
      qtyDelivered: num(cell(row, "qty_delivered")),
      qtyLeft: num(cell(row, "qty_left")),
      focDelivered: num(cell(row, "foc_delivered")),
      focLeft: num(cell(row, "foc_left")),
      deliveryStatus: cleanSpaces(text(cell(row, "status"))),
      doNo: text(doNoVal) ? cleanSpaces(pyStr(doNoVal)).toUpperCase() : null,
      lineKey: `${k}|${n}`,
      row: rIdx + 1,
    });
  }
  return finish(out);
}

/** The counts and the date range of a parsed listing. */
function finish(out: DoListing): DoListing {
  if (out.lines.length === 0) out.warnings.push("No DO lines found in the file.");
  out.docCount = new Set(out.lines.map((ln) => (out.perDo ? ln.doNo || ln.docNo : ln.docNo))).size;
  for (const ln of out.lines) {
    if (out.dateMin === null || ln.trxnDate < out.dateMin) out.dateMin = ln.trxnDate;
    if (out.dateMax === null || ln.trxnDate > out.dateMax) out.dateMax = ln.trxnDate;
  }
  return out;
}

/**
 * Rows of the per-DO export. A DO starts on a row with a DO number (or a Ref No); the rows under it that only
 * have a product are that DO's other products and take its numbers, buyer and date. A product with QTY Issue 0
 * is on the bill but was not delivered by this DO: it is kept as written and counts for nothing in the recon.
 */
function parsePerDoRows(
  rows: Cell[][],
  headerIdx: number,
  cell: (row: Cell[], key: HeaderField) => Cell,
  out: DoListing,
): void {
  let last: { doNo: string; docNo: string; memberCode: string; name: string; trxnDate: IsoDate; status: string } | null = null;
  // A DO whose own row could not be read: its product rows must not fall to the DO above.
  let skipping = false;
  const occurrences = new Map<string, number>();
  for (let rIdx = headerIdx + 1; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx];
    if (!row.some((v) => v !== null && pyStrip(pyStr(v)) !== "")) continue;
    const doNo = cleanSpaces(text(cell(row, "do_no"))).toUpperCase();
    const refNo = cleanSpaces(text(cell(row, "doc_no"))).toUpperCase();
    const productText = text(cell(row, "product"));
    const [productCode, productName] = splitProduct(productText);
    if (!doNo && !refNo && !productCode && !productName) continue;
    if (doNo || refNo) {
      const tdate = cellDate(cell(row, "trxn_date"));
      if (tdate === null) {
        out.warnings.push(`Row ${rIdx + 1}: missing date - skipped.`);
        skipping = true;
        continue;
      }
      skipping = false;
      last = {
        doNo,
        // The bill the DO draws on. A DO without one is its own document.
        docNo: refNo || doNo,
        memberCode: cleanSpaces(text(cell(row, "member_code"))).toUpperCase(),
        name: cleanSpaces(text(cell(row, "name"))),
        trxnDate: tdate,
        status: cleanSpaces(text(cell(row, "status"))),
      };
    } else if (skipping || last === null) {
      if (last === null && !skipping) out.warnings.push(`Row ${rIdx + 1}: product without a DO no. - skipped.`);
      continue;
    }
    if (Array.from(productText.matchAll(/•/gu)).length > 1) {
      out.warnings.push(`Row ${rIdx + 1}: more than one product in the cell - read as one line.`);
    }
    const doc = last.doNo || last.docNo;
    const k = `${doc}|${productCode || "-"}`;
    const n = (occurrences.get(k) ?? 0) + 1;
    occurrences.set(k, n);
    out.lines.push({
      docNo: last.docNo,
      memberCode: last.memberCode,
      customerName: last.name,
      customerKey: nameKey(last.name),
      trxnDate: last.trxnDate,
      productCode,
      productName,
      qtyDelivered: num(cell(row, "qty_delivered")),
      qtyLeft: 0,
      focDelivered: 0,
      focLeft: 0,
      deliveryStatus: last.status,
      doNo: last.doNo || null,
      lineKey: `${k}|${n}`,
      row: rIdx + 1,
    });
  }
}

/** Parse the CS 'Issue DO Listing' export (.xlsx bytes). */
export async function parseDoListing(data: WorkbookData): Promise<DoListing> {
  return parseDoSheets(await loadWorkbook(data));
}

/** True when one of the first three sheets has the DO listing's header row. */
export function looksLikeDoSheets(sheets: SheetData[]): boolean {
  return sheets.slice(0, 3).some((ws) => findHeader(ws.rows)[0] !== null);
}
