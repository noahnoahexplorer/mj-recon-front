/**
 * The three rapidfuzz scorers the bot uses, reproduced exactly (same arithmetic, so the same doubles):
 * `fuzz.ratio`, `fuzz.token_sort_ratio`, `fuzz.token_set_ratio`, plus `process.extractOne`.
 * Scores are 0-100. Verified against rapidfuzz 3.14 in tests/engine/parity.test.ts.
 */
import { pySplit } from "./pyre";

function codePoints(s: string): string[] {
  return Array.from(s);
}

/** Length of the longest common subsequence. */
function lcsLength(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let prev = new Array<number>(short.length + 1).fill(0);
  let curr = new Array<number>(short.length + 1).fill(0);
  for (let i = 1; i <= long.length; i += 1) {
    const ch = long[i - 1];
    for (let j = 1; j <= short.length; j += 1) {
      curr[j] = ch === short[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[short.length];
}

/** Insertions + deletions needed to turn `a` into `b`. */
function indelDistance(a: string[], b: string[]): number {
  return a.length + b.length - 2 * lcsLength(a, b);
}

function ratioOf(a: string[], b: string[], scoreCutoff: number): number {
  const lensum = a.length + b.length;
  const normDist = lensum === 0 ? 0 : indelDistance(a, b) / lensum;
  const normSim = 1.0 - normDist;
  return normSim >= scoreCutoff / 100 ? normSim * 100 : 0;
}

/** `rapidfuzz.fuzz.ratio`: normalised indel similarity. Returns 0 when the score is below `scoreCutoff`. */
export function ratio(s1: string, s2: string, scoreCutoff = 0): number {
  return ratioOf(codePoints(s1), codePoints(s2), scoreCutoff);
}

function sortedTokens(s: string): string[] {
  return pySplit(s).sort();
}

/** `rapidfuzz.fuzz.token_sort_ratio`: `ratio` after sorting the words of both strings. */
export function tokenSortRatio(s1: string, s2: string): number {
  return ratio(sortedTokens(s1).join(" "), sortedTokens(s2).join(" "));
}

function normDistance(dist: number, lensum: number): number {
  return lensum > 0 ? 100 - (100 * dist) / lensum : 100;
}

/** `rapidfuzz.fuzz.token_set_ratio`: compares the shared words and the words unique to each side. */
export function tokenSetRatio(s1: string, s2: string): number {
  if (!s1 || !s2) return 0;
  const tokensA = Array.from(new Set(sortedTokens(s1)));
  const tokensB = Array.from(new Set(sortedTokens(s2)));
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  const intersect = tokensA.filter((t) => setB.has(t));
  const diffAb = tokensA.filter((t) => !setB.has(t));
  const diffBa = tokensB.filter((t) => !setA.has(t));

  // One sentence is part of the other one.
  if (intersect.length > 0 && (diffAb.length === 0 || diffBa.length === 0)) return 100;

  const diffAbJoined = codePoints(diffAb.join(" "));
  const diffBaJoined = codePoints(diffBa.join(" "));
  const abLen = diffAbJoined.length;
  const baLen = diffBaJoined.length;
  const sectLen = codePoints(intersect.join(" ")).length;
  const sep = sectLen !== 0 ? 1 : 0;

  // String lengths of sect+ab and sect+ba.
  const sectAbLen = sectLen + sep + abLen;
  const sectBaLen = sectLen + sep + baLen;

  const dist = indelDistance(diffAbJoined, diffBaJoined);
  const result = normDistance(dist, sectAbLen + sectBaLen);
  if (sectLen === 0) return result;

  // sect+ab <-> sect and sect+ba <-> sect only differ by the appended part.
  const sectAbRatio = normDistance(sep + abLen, sectLen + sectAbLen);
  const sectBaRatio = normDistance(sep + baLen, sectLen + sectBaLen);
  return Math.max(result, sectAbRatio, sectBaRatio);
}

/**
 * `rapidfuzz.process.extractOne(query, choices, scorer=fuzz.ratio, score_cutoff=...)`.
 * Returns the first choice with the highest score, or `null` when none reaches the cutoff.
 */
export function extractOne(
  query: string,
  choices: readonly string[],
  scoreCutoff: number,
): { choice: string; score: number; index: number } | null {
  const q = codePoints(query);
  let best: { choice: string; score: number; index: number } | null = null;
  for (let index = 0; index < choices.length; index += 1) {
    const choice = choices[index];
    const score = ratioOf(q, codePoints(choice), scoreCutoff);
    if (score >= scoreCutoff && (best === null || score > best.score)) {
      best = { choice, score, index };
      if (score === 100) break;
    }
  }
  return best;
}
