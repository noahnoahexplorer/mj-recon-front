import "server-only";

import { NRIC_RE } from "@/lib/engine";

const PHONE_RE = /(?<!\d)(?:\+?6?0)1\d[-\s]?\d{3,4}[-\s]?\d{4}(?!\d)/g;
const PASSPORT_RE = /(nric\s*\/?\s*passport\s*no\.?\s*:?\s*|passport\s*(?:no\.?)?\s*:?\s*)([A-Z]{1,2}\d{6,9})\b/gi;

/**
 * Replace NRIC / passport numbers with placeholders ([ID1], [ID2] ...) and phone numbers with
 * [PHONE] before any text is sent to Claude. The mapping stays on the server so the real number
 * can be put back into the saved record; Claude only ever sees and returns the placeholder.
 */
export function redactIds(text: string): { text: string; mapping: Record<string, string> } {
  const mapping: Record<string, string> = {};
  const key = (value: string) => {
    for (const [k, v] of Object.entries(mapping)) if (v === value) return k;
    const k = `[ID${Object.keys(mapping).length + 1}]`;
    mapping[k] = value;
    return k;
  };
  let out = NRIC_RE.sub((m) => key(m[0]), text);
  out = out.replace(PASSPORT_RE, (_m, label: string, id: string) => label + key(id));
  out = out.replace(PHONE_RE, "[PHONE]");
  return { text: out, mapping };
}
