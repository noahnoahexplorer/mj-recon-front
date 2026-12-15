/**
 * Python-compatible text primitives.
 *
 * The engine is a port of the Telegram bot's Python code and must produce the same results on the same input.
 * Python's `re` (on `str`) and JavaScript's `RegExp` disagree on what `\b`, `\w`, `\d` and `\s` mean for
 * non-ASCII text, and `str.strip()` / `str.split()` use a different whitespace set than `trim()`. Everything
 * that depends on those semantics goes through this module.
 */

/** Characters for which Python's `str.isspace()` is true. This is also what `\s` matches in a `str` pattern. */
const PY_WS_CLASS =
  "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
/** Python `\w`: `str.isalnum()` or underscore. */
const PY_WORD_CLASS = "\\p{L}\\p{N}_";
const PY_BOUNDARY = `(?:(?<=[${PY_WORD_CLASS}])(?![${PY_WORD_CLASS}])|(?<![${PY_WORD_CLASS}])(?=[${PY_WORD_CLASS}]))`;

const WS_RUN = new RegExp(`[${PY_WS_CLASS}]+`, "u");
const WS_RUN_G = new RegExp(`[${PY_WS_CLASS}]+`, "gu");
const WS_LEAD = new RegExp(`^[${PY_WS_CLASS}]+`, "u");
const WS_TRAIL = new RegExp(`[${PY_WS_CLASS}]+$`, "u");

/** Translate a Python regex source (as used by the bot) into a JavaScript `u`-mode source. */
function translate(src: string): { source: string; ignoreCase: boolean } {
  let i = 0;
  let out = "";
  let inClass = false;
  let ignoreCase = false;
  if (src.startsWith("(?i)")) {
    ignoreCase = true;
    i = 4;
  }
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      const nx = src[i + 1];
      if (nx === undefined) throw new Error(`Dangling backslash in pattern: ${src}`);
      i += 2;
      switch (nx) {
        case "d":
          out += "\\p{Nd}";
          break;
        case "D":
          out += "\\P{Nd}";
          break;
        case "w":
          out += inClass ? PY_WORD_CLASS : `[${PY_WORD_CLASS}]`;
          break;
        case "s":
          out += inClass ? PY_WS_CLASS : `[${PY_WS_CLASS}]`;
          break;
        case "W":
          if (inClass) throw new Error(`\\W inside a character class is not supported: ${src}`);
          out += `[^${PY_WORD_CLASS}]`;
          break;
        case "S":
          if (inClass) throw new Error(`\\S inside a character class is not supported: ${src}`);
          out += `[^${PY_WS_CLASS}]`;
          break;
        case "b":
          if (inClass) throw new Error(`\\b inside a character class is not supported: ${src}`);
          out += PY_BOUNDARY;
          break;
        case "B":
        case "A":
        case "Z":
          throw new Error(`\\${nx} is not supported: ${src}`);
        default:
          out += "\\" + nx;
      }
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      out += ch;
      i += 1;
      if (src[i] === "^") {
        out += "^";
        i += 1;
      }
      if (src[i] === "]") {
        out += "\\]";
        i += 1;
      }
      continue;
    }
    if (ch === ".") {
      // Python's dot matches everything except a line feed; JavaScript's also skips CR, U+2028 and U+2029.
      out += "[^\\n]";
      i += 1;
      continue;
    }
    if (ch === "$") {
      // Python's `$` also matches just before a newline that ends the string.
      out += "(?=\\n?$)";
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return { source: out, ignoreCase };
}

/** A compiled Python-style pattern with the `re` module's entry points. */
export class PyRe {
  private readonly source: string;
  private readonly flags: string;
  private plain?: RegExp;
  private global?: RegExp;
  private sticky?: RegExp;
  private full?: RegExp;

  constructor(pythonSource: string, flags = "") {
    const t = translate(pythonSource);
    this.source = t.source;
    this.flags = "u" + (t.ignoreCase || flags.includes("i") ? "i" : "");
  }

  /** `re.search` */
  search(s: string): RegExpExecArray | null {
    this.plain ??= new RegExp(this.source, this.flags);
    return this.plain.exec(s);
  }

  test(s: string): boolean {
    return this.search(s) !== null;
  }

  /** `re.match`: must match at the start of the string. */
  match(s: string): RegExpExecArray | null {
    this.sticky ??= new RegExp(this.source, this.flags + "y");
    this.sticky.lastIndex = 0;
    return this.sticky.exec(s);
  }

  /** `re.fullmatch` */
  fullmatch(s: string): RegExpExecArray | null {
    this.full ??= new RegExp(`^(?:${this.source})$`, this.flags);
    return this.full.exec(s);
  }

  /** `re.finditer` */
  finditer(s: string): RegExpExecArray[] {
    this.global ??= new RegExp(this.source, this.flags + "g");
    return Array.from(s.matchAll(this.global)) as RegExpExecArray[];
  }

  /** `re.sub` */
  sub(repl: string | ((m: RegExpExecArray) => string), s: string): string {
    this.global ??= new RegExp(this.source, this.flags + "g");
    if (typeof repl === "string") return s.replace(this.global, () => repl);
    return s.replace(this.global, (...args: unknown[]) => {
      // args: match, ...groups, offset, input[, namedGroups]
      const offsetIdx = args.findIndex((a, idx) => idx > 0 && typeof a === "number");
      const m = args.slice(0, offsetIdx) as unknown as RegExpExecArray;
      m.index = args[offsetIdx] as number;
      m.input = args[offsetIdx + 1] as string;
      return repl(m);
    });
  }

  /** `re.split` (patterns here have no capture groups) */
  split(s: string): string[] {
    this.plain ??= new RegExp(this.source, this.flags);
    return s.split(this.plain);
  }
}

const cache = new Map<string, PyRe>();

/** Compile (and cache) a Python regex source. `flags` may contain "i". A leading `(?i)` also works. */
export function re(pythonSource: string, flags = ""): PyRe {
  const key = flags + "\u0000" + pythonSource;
  let r = cache.get(key);
  if (!r) {
    r = new PyRe(pythonSource, flags);
    cache.set(key, r);
  }
  return r;
}

/** `re.escape` for building patterns from literal text. */
export function reEscape(text: string): string {
  return text.replace(/[.^$*+?()[\]{}|\\/]/g, "\\$&");
}

/** `str.strip()` (Python whitespace) or `str.strip(chars)`. */
export function pyStrip(s: string, chars?: string): string {
  if (chars === undefined) return s.replace(WS_LEAD, "").replace(WS_TRAIL, "");
  const set = new Set(Array.from(chars));
  const cps = Array.from(s);
  let a = 0;
  let b = cps.length;
  while (a < b && set.has(cps[a])) a += 1;
  while (b > a && set.has(cps[b - 1])) b -= 1;
  return cps.slice(a, b).join("");
}

/** `str.split()` with no arguments: split on runs of whitespace, no empty strings. */
export function pySplit(s: string): string[] {
  return s.split(WS_RUN).filter((t) => t !== "");
}

/** True when `str.strip()` would leave nothing. */
export function isBlank(s: string | null | undefined): boolean {
  return !s || s.replace(WS_RUN_G, "") === "";
}

// Built with the constructor (not literals): the project's TS target predates Unicode property escapes.
const CASED = new RegExp("[\\p{Lu}\\p{Ll}\\p{Lt}]", "u");

/** `str.title()` */
export function pyTitle(s: string): string {
  let out = "";
  let prevCased = false;
  for (const ch of s) {
    if (CASED.test(ch)) {
      out += prevCased ? ch.toLowerCase() : ch.toUpperCase();
      prevCased = true;
    } else {
      out += ch;
      prevCased = false;
    }
  }
  return out;
}

const ND = new RegExp("^\\p{Nd}$", "u");

/** Value of one Unicode decimal digit. Decimal digits come in runs of ten (0-9) in every script. */
function digitValue(ch: string): number {
  const cp = ch.codePointAt(0) as number;
  if (cp >= 0x30 && cp <= 0x39) return cp - 0x30;
  let start = cp;
  while (cp - start < 60 && ND.test(String.fromCodePoint(start - 1))) start -= 1;
  return (cp - start) % 10;
}

/** Replace every Unicode decimal digit (e.g. full-width "１２") with its ASCII digit. */
export function asciiDigits(text: string): string {
  let ascii = "";
  for (const ch of text) ascii += ND.test(ch) ? String(digitValue(ch)) : ch;
  return ascii;
}

/** `int(text)` for text matched by `\d+`: Python accepts any Unicode decimal digits, JavaScript does not. */
export function pyInt(text: string): number {
  return Number.parseInt(asciiDigits(text), 10);
}

const FLOAT_RE = /^[+-]?(?:\d+(?:_\d+)*\.?(?:\d+(?:_\d+)*)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?$/;

/** `float(text)`, or `null` where Python raises ValueError. ("inf" / "nan" are treated as not a number.) */
export function pyFloat(text: string): number | null {
  const s = asciiDigits(pyStrip(text));
  if (!FLOAT_RE.test(s)) return null;
  const n = Number(s.replaceAll("_", ""));
  return Number.isFinite(n) ? n : null;
}

/** `round(x)` to an integer: Python rounds halves to the nearest even number. */
export function pyRound(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Compare two strings the way Python does (by code point; equal to UTF-16 order for the BMP). */
export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Remove duplicates, keeping first occurrences (Python's `list(dict.fromkeys(xs))`). */
export function uniq<T>(xs: Iterable<T>): T[] {
  return Array.from(new Set(xs));
}
