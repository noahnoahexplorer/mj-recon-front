/**
 * Treatment catalog + deterministic treatment-name standardisation.
 *
 * MJ staff type treatments free-form ("Hepa +Aot 3/6", "AO NAD(no gluta)", "fatty liver treatment
 * (plaque + gluta) 3/6 & Immune Booster 2/3"). This module turns that text into canonical treatment
 * codes using an alias dictionary (editable in the catalog), with typo tolerance, session extraction
 * ("3/6", "5th") and negation handling ("no gluta").
 *
 * In the web app typed bookings are read by Claude; this deterministic path is used for the appointment
 * sheet import and for resolving codes/aliases.
 */
import { extractOne } from "./fuzz";
import { isBlank, pyInt, pySplit, pyStrip, re } from "./pyre";
import { cleanSpaces, DOC_REF_RE, MEMBER_CODE_RE } from "./textnorm";

export const NOISE_WORDS: ReadonlySet<string> = new Set([
  "iv", "drip", "drips", "infusion", "infusions", "therapy", "therapies", "treatment", "treatments",
  "inj", "injection", "injections", "jab", "jabs", "vaccine", "vaccines", "vaccination",
  "session", "sessions", "dose", "doses", "vial", "vials", "nebu", "nebulizer", "nebuliser",
  "for", "under", "package", "pkg", "tresure", "treasure", "after", "before", "with", "and",
  "the", "of", "to", "by", "on", "in", "only", "add", "plus", "then", "pls", "please",
  "tad", "x", "time", "times", "nd", "rd", "st", "th", "done", "new", "first", "second",
  "third", "repeat", "follow", "up", "followup", "proceed", "standby", "stanby", "kindly",
  "g101", "g1o1",
]);

const SESSION_FRACTION_RE = re(String.raw`\(?\s*(\d{1,2})\s*/\s*(\d{1,2})\s*\)?`);
const SESSION_ORDINAL_RE = re(String.raw`\(?\s*\b(\d{1,2})\s*(?:st|nd|rd|th)\b\s*(?:dose|session|time)?\s*\)?`, "i");
const AMOUNT_RE = re(String.raw`\brm\s*\d[\d,.]*(?:\s*[+=\-]\s*\d[\d,.]*)*`, "i");

/** Lower-cased text -> text with common spelling variants unified. */
const PRENORMALIZE: Array<[string, string]> = [
  [String.raw`\bvit(?:amin|a)?s?\.?\s*(?=[a-z0-9])`, "vit "],
  [String.raw`\banti[\s-]?oxidants?\b`, "antioxidant"],
  [String.raw`\bantioxidants\b`, "antioxidant"],
  [String.raw`\bimmune\s*boost(?:er|ers)?\b`, "immune booster"],
  [String.raw`\bct[\s-]*dna\b`, "ct dna"],
  [String.raw`\bigf[\s-]*1\b`, "igf 1"],
  [String.raw`\bstem[\s-]*cells?\b`, "stem cell"],
  [String.raw`\bnk[\s-]*cells?\b`, "nk cell"],
  [String.raw`\bhep[\s-]+a\b`, "hep a"],
  [String.raw`\bfollow[\s-]*up\b`, "follow up"],
  [String.raw`\b(?:f2f|face[\s-]to[\s-]face|phone|online|tele)\b`, " "],
  [String.raw`\bplaq(?:x|ue)\s*(?:[+&,]|and)?\s*gluta(?:thione)?\b`, "plaqx gluta"],
  [String.raw`\b\d+\s*(?:x\s*)?vials?\b`, " "],
  [String.raw`\(\s*\d+\s*\)`, " "],
  [String.raw`\b\d+\s*(?:mls?|cc)\b`, " "],
  [String.raw`\b\d+\s*times?\b`, " "],
  [String.raw`\bx\s*\d+\b`, " "],
];

function prenormalize(s: string): string {
  for (const [pat, rep] of PRENORMALIZE) s = re(pat).sub(rep, s);
  return s;
}

/** Normalise an alias the same way input text is normalised (without separators). */
export function normAlias(text: string): string {
  let s = prenormalize(text.toLowerCase());
  s = re("[^a-z0-9 ]+").sub(" ", s);
  return pySplit(s)
    .filter((t) => !NOISE_WORDS.has(t))
    .join(" ");
}

export interface Treatment {
  code: string;
  name: string;
  category: string;
  /** False for consultations: no DO is expected. */
  requiresDo: boolean;
  /** DO product codes that count as this treatment. */
  productCodes: string[];
  /** Products sometimes keyed instead (e.g. "plaqx" billed as CHOLESTEROL THERAPY): matched as "different product". */
  relatedProductCodes: string[];
  active: boolean;
  notes: string;
}

/** One treatment found in free text. `code` is null when nothing in the catalog fits. */
export interface ItemMatch {
  code: string | null;
  /** The text as written (normalised fragment). */
  raw: string;
  sessionNo: number | null;
  sessionTotal: number | null;
  note: string;
  /** True when a typo correction was needed to match. */
  fuzzy: boolean;
  /** True when the item was found in the remarks ("add on X") rather than the treatment field. */
  fromRemarks: boolean;
}

export function newItemMatch(code: string | null, raw: string, extra: Partial<ItemMatch> = {}): ItemMatch {
  return { code, raw, sessionNo: null, sessionTotal: null, note: "", fuzzy: false, fromRemarks: false, ...extra };
}

export interface NormalizeResult {
  items: ItemMatch[];
  notes: string[];
  /** Codes of the recognised items, in order. */
  codes: string[];
  /** Raw text of the unrecognised items. */
  unknown: string[];
}

type ChunkMatch = [code: string | null, raw: string, fuzzy: boolean];
type SessionMarker = [no: number, total: number | null];

function splitList(value: string | null | undefined): string[] {
  return re("[;|]")
    .split(value ?? "")
    .map((p) => pyStrip(p).toUpperCase())
    .filter((p) => p !== "");
}

export class Catalog {
  /** code -> treatment, in catalog order. */
  readonly treatments: Map<string, Treatment>;
  /** normalised alias -> code. Canonical names and codes are aliases too. */
  readonly aliases: Map<string, string>;
  readonly maxAliasTokens: number;
  /** Every word used by an alias, plus the noise words (for typo correction). Sorted. */
  readonly vocab: string[];
  /** product code -> treatment codes that list it. */
  readonly productIndex: Map<string, string[]>;
  private readonly vocabSet: Set<string>;

  /**
   * @param treatments in catalog order (the order decides ties: first treatment listing a product code wins)
   * @param aliases `[alias as written, code]` pairs; on a clash the first alias wins
   */
  constructor(treatments: Iterable<Treatment>, aliases: Iterable<readonly [string, string]>) {
    this.treatments = new Map();
    for (const t of treatments) this.treatments.set(t.code, t);
    this.aliases = new Map();
    for (const [alias, code] of aliases) {
      const na = normAlias(alias);
      if (na && this.treatments.has(code) && !this.aliases.has(na)) this.aliases.set(na, code);
    }
    // Canonical names and codes are always aliases too.
    for (const t of this.treatments.values()) {
      for (const extra of [t.name, t.code.replaceAll("_", " ")]) {
        const na = normAlias(extra);
        if (na && !this.aliases.has(na)) this.aliases.set(na, t.code);
      }
    }
    let maxTokens = 1;
    const words = new Set<string>(NOISE_WORDS);
    let any = false;
    for (const a of this.aliases.keys()) {
      const toks = pySplit(a);
      maxTokens = any ? Math.max(maxTokens, toks.length) : toks.length;
      any = true;
      for (const tok of toks) words.add(tok);
    }
    this.maxAliasTokens = maxTokens;
    this.vocab = Array.from(words).sort();
    this.vocabSet = words;
    this.productIndex = new Map();
    for (const t of this.treatments.values()) {
      for (const p of t.productCodes) {
        const list = this.productIndex.get(p);
        if (list) list.push(t.code);
        else this.productIndex.set(p, [t.code]);
      }
    }
  }

  /** Build from the text of catalog/treatments.csv. */
  static fromCsv(csvText: string): Catalog {
    const { treatments, aliases } = parseCatalogCsv(csvText);
    return new Catalog(treatments.values(), aliases);
  }

  // ------------------------------------------------------------------ lookups
  get(code: string | null | undefined): Treatment | undefined {
    return this.treatments.get(code || "");
  }

  name(code: string | null | undefined): string {
    const t = this.get(code);
    return t ? t.name : code || "UNKNOWN";
  }

  productsFor(code: string | null | undefined): string[] {
    return this.get(code)?.productCodes ?? [];
  }

  relatedFor(code: string | null | undefined): string[] {
    return this.get(code)?.relatedProductCodes ?? [];
  }

  treatmentForProduct(productCode: string | null | undefined): string | null {
    const codes = this.productIndex.get((productCode || "").toUpperCase());
    return codes && codes.length > 0 ? codes[0] : null;
  }

  /** Accept a code, canonical name or any alias; return the canonical code. */
  resolveCode(text: string | null | undefined): string | null {
    if (!text) return null;
    const raw = pyStrip(text);
    if (this.treatments.has(raw.toUpperCase())) return raw.toUpperCase();
    for (const t of this.treatments.values()) {
      if (t.name.toLowerCase() === raw.toLowerCase()) return t.code;
    }
    const na = normAlias(raw);
    const direct = this.aliases.get(na);
    if (direct) return direct;
    const res = this.normalize(raw);
    return res.codes.length === 1 && res.unknown.length === 0 ? res.codes[0] : null;
  }

  // ------------------------------------------------------------------ normalisation
  /** Typo correction for one word: the closest vocabulary word when it is at least 85% similar. */
  correctToken(tok: string): [string, boolean] {
    if (this.vocabSet.has(tok) || Array.from(tok).length < 5 || /^[0-9]+$/.test(tok)) return [tok, false];
    const best = extractOne(tok, this.vocab, 85);
    return best ? [best.choice, true] : [tok, false];
  }

  /** Return [(code|null, raw fragment, fuzzy)] for one chunk of text. */
  private matchChunk(chunk: string): ChunkMatch[] {
    const s = re(String.raw`[()/;:\n]|(?<!\d)\.(?!\d)|\s-\s|\s-|-\s|^-`).sub(" | ", chunk);
    const tokens: string[] = [];
    const fuzzyFlags: boolean[] = [];
    for (const rt of pySplit(s)) {
      if (rt === "|") {
        tokens.push("|");
        fuzzyFlags.push(false);
        continue;
      }
      const stripped = re("[^a-z0-9]").sub("", rt);
      if (!stripped) continue;
      const [t, fz] = this.correctToken(stripped);
      if (NOISE_WORDS.has(t)) continue;
      tokens.push(t);
      fuzzyFlags.push(fz);
    }
    const out: ChunkMatch[] = [];
    const unknownBuf: string[] = [];
    const flush = () => {
      if (unknownBuf.length > 0) {
        const frag = unknownBuf.join(" ");
        if (frag.length > 1) out.push([null, frag, false]);
        unknownBuf.length = 0;
      }
    };
    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok === "|") {
        flush();
        i += 1;
        continue;
      }
      let matched = false;
      for (let length = Math.min(this.maxAliasTokens, tokens.length - i); length > 0; length -= 1) {
        const window = tokens.slice(i, i + length);
        if (window.includes("|")) continue;
        const cand = window.join(" ");
        const code = this.aliases.get(cand);
        if (code) {
          flush();
          out.push([code, cand, fuzzyFlags.slice(i, i + length).some(Boolean)]);
          i += length;
          matched = true;
          break;
        }
      }
      if (matched) continue;
      if (/^[0-9]+$/.test(tok) || tok.length <= 1) {
        i += 1;
        continue;
      }
      unknownBuf.push(tok);
      i += 1;
    }
    flush();
    return out;
  }

  /**
   * Free text -> treatment items.
   * @param extraSessionText where to look for a session marker ("3/6") when the treatment text has none
   *        (the Package field).
   */
  normalize(text: string | null | undefined, extraSessionText?: string | null): NormalizeResult {
    const items: ItemMatch[] = [];
    const notes: string[] = [];
    const done = (): NormalizeResult => ({
      items,
      notes,
      codes: items.filter((i) => i.code).map((i) => i.code as string),
      unknown: items.filter((i) => !i.code).map((i) => i.raw),
    });
    if (!text || !cleanSpaces(text)) return done();
    let s = DOC_REF_RE.sub(" ", String(text));
    s = MEMBER_CODE_RE.sub(" ", s);
    s = AMOUNT_RE.sub(" ", s);
    s = s.toLowerCase();
    // "R2 (2 gluta 2 ascorbic acid)" is R2 only - the bracket describes R2.
    s = re(String.raw`\br2\s*(?:inj\w*)?\s*\([^)]*\)?`).sub(" r2 ", s);
    // "double gluta" modifies the drip and is not a separate treatment.
    if (re(String.raw`\bdouble\s+gluta`).test(s)) notes.push("double gluta");
    s = re(String.raw`\bdouble\s+gluta(?:thione)?(?:\s+tad)?\b`).sub(" ", s);
    // "no gluta" means leave GLUTA out.
    const excluded = new Set<string>();
    const negation = String.raw`\b(?:no|without|w/o|excl(?:uding)?)\.?\s+`;
    for (const m of re(negation + "([a-z][a-z0-9]*)").finditer(s)) {
      const code = this.aliases.get(normAlias(m[1]));
      if (code) {
        excluded.add(code);
        notes.push(`no ${m[1]}`);
      }
    }
    s = re(negation + "[a-z][a-z0-9]*").sub(" ", s);
    // "KIV X" (keep in view) is tentative - leave X out.
    if (re(String.raw`\bkiv\b`).test(s)) notes.push("KIV (tentative) item ignored");
    s = re(String.raw`\bkiv\b[^,+&()\n]*`).sub(" ", s);
    s = prenormalize(s);

    // Chunk at top-level separators so session markers attach to the right items.
    let chunks: string[] = [];
    let depth = 0;
    let buf = "";
    for (const ch of s) {
      if (ch === "(") depth += 1;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (depth === 0 && ",&+\n;".includes(ch)) {
        chunks.push(buf);
        buf = "";
      } else {
        buf += ch;
      }
    }
    chunks.push(buf);
    chunks = chunks.filter((c) => !isBlank(c));

    const perChunk: Array<[ChunkMatch[], SessionMarker | null]> = [];
    let markerCount = 0;
    for (let chunk of chunks) {
      let marker: SessionMarker | null = null;
      let m = SESSION_FRACTION_RE.search(chunk);
      if (m && pyInt(m[2]) >= pyInt(m[1]) && pyInt(m[1]) >= 1) {
        marker = [pyInt(m[1]), pyInt(m[2])];
        chunk = chunk.slice(0, m.index) + " " + chunk.slice(m.index + m[0].length);
      } else {
        m = SESSION_ORDINAL_RE.search(chunk);
        if (m) {
          marker = [pyInt(m[1]), null];
          chunk = chunk.slice(0, m.index) + " " + chunk.slice(m.index + m[0].length);
        }
      }
      if (marker) markerCount += 1;
      perChunk.push([this.matchChunk(chunk), marker]);
    }

    let globalMarker: SessionMarker | null = null;
    if (markerCount === 1 && perChunk.length > 0 && perChunk[perChunk.length - 1][1]) {
      globalMarker = perChunk[perChunk.length - 1][1];
    }
    if (markerCount === 0 && extraSessionText) {
      const m = SESSION_FRACTION_RE.search(extraSessionText);
      if (m && pyInt(m[2]) >= pyInt(m[1]) && pyInt(m[1]) >= 1) globalMarker = [pyInt(m[1]), pyInt(m[2])];
    }

    const seen = new Set<string>();
    for (const [matches, marker] of perChunk) {
      const use = globalMarker ?? marker;
      for (const [code, raw, fz] of matches) {
        if (code && (excluded.has(code) || seen.has(code))) continue;
        if (code) seen.add(code);
        const item = newItemMatch(code, raw, { fuzzy: fz });
        if (use) {
          item.sessionNo = use[0];
          item.sessionTotal = use[1];
        }
        items.push(item);
      }
    }
    return done();
  }

  /** Billable extras mentioned in remarks: 'add on X', 'done X', 'X done by', 'X (self pay)'. */
  extractRemarkItems(remarks: string | null | undefined, existing?: Iterable<string>): ItemMatch[] {
    if (!remarks) return [];
    const have = new Set<string>(existing ?? []);
    const text = remarks.toLowerCase();
    const phrases: string[] = [];
    for (const pat of [
      String.raw`\badd[\s-]*on\b[:\s-]*([^.;\n*]+)`,
      String.raw`\bdone\s+(?!by\b)([a-z0-9 \-+&,]+)`,
      String.raw`([a-z0-9 \-+&]+?)\s+done\s+by\b`,
      String.raw`([a-z0-9 \-+&]+?)\s*\(?\s*self[\s-]*pay`,
    ]) {
      for (const m of re(pat).finditer(text)) phrases.push(m[1]);
    }
    const items: ItemMatch[] = [];
    for (const ph of phrases) {
      for (const it of this.normalize(ph).items) {
        if (it.code && !have.has(it.code)) {
          have.add(it.code);
          it.fromRemarks = true;
          items.push(it);
        }
      }
    }
    return items;
  }

  // ------------------------------------------------------------------ prompt helpers
  /** One line per active treatment for the Claude system prompt: `- CODE = NAME [category] (aka: ...)`. */
  describeForPrompt(): string {
    const byCode = new Map<string, string[]>();
    for (const [alias, code] of this.aliases) {
      const list = byCode.get(code);
      if (list) list.push(alias);
      else byCode.set(code, [alias]);
    }
    const lines: string[] = [];
    const sorted = Array.from(this.treatments.values()).sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
    for (const t of sorted) {
      if (!t.active) continue;
      const al = [...(byCode.get(t.code) ?? [])]
        .sort((a, b) => Array.from(a).length - Array.from(b).length)
        .slice(0, 10)
        .join(", ");
      lines.push(`- ${t.code} = ${t.name} [${t.category}] (aka: ${al})`);
    }
    return lines.join("\n");
  }
}

// ----------------------------------------------------------------------------- CSV

/** Minimal RFC 4180 reader (quoted fields, doubled quotes, CRLF). Returns rows of fields. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let started = false;
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      started = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      started = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      if (started || field !== "") {
        row.push(field);
        rows.push(row);
      }
      row = [];
      field = "";
      started = false;
    } else {
      field += ch;
      started = true;
    }
  }
  if (started || field !== "") {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Parse the treatment master CSV (`code,name,category,requires_do,product_codes,related_product_codes,aliases,notes`,
 * lists separated by `;` or `|`). Returns treatments in file order and `alias as written -> code`.
 */
export function parseCatalogCsv(text: string): { treatments: Map<string, Treatment>; aliases: Map<string, string> } {
  const treatments = new Map<string, Treatment>();
  const aliases = new Map<string, string>();
  const rows = parseCsv(text);
  if (rows.length === 0) return { treatments, aliases };
  const header = rows[0];
  for (const r of rows.slice(1)) {
    const row = new Map<string, string>();
    header.forEach((h, i) => row.set(h, r[i] ?? ""));
    const code = pyStrip(row.get("code") ?? "").toUpperCase();
    const name = pyStrip(row.get("name") ?? "");
    if (!code || !name) continue;
    treatments.set(code, {
      code,
      name,
      category: pyStrip(row.get("category") ?? ""),
      requiresDo: ["1", "true", "yes", "y"].includes(pyStrip(row.get("requires_do") || "1").toLowerCase()),
      productCodes: splitList(row.get("product_codes")),
      relatedProductCodes: splitList(row.get("related_product_codes")),
      active: !["0", "false", "no", "n"].includes(pyStrip(row.get("active") || "1").toLowerCase()),
      notes: pyStrip(row.get("notes") ?? ""),
    });
    for (const alias of re("[;|]").split(row.get("aliases") ?? "")) {
      if (pyStrip(alias)) aliases.set(pyStrip(alias), code);
    }
  }
  return { treatments, aliases };
}
