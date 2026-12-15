const ACRONYMS = new Set([
  "IV", "NAD", "NK", "EECP", "PRP", "CT", "DNA", "DHEA", "IGF", "NAC", "SC", "AO", "IB", "FOC", "MJO", "DO",
  "LFT", "FBC", "EBV", "VIP", "HP", "TT", "TP", "HSS",
]);

/**
 * Catalog names are stored in capitals ("ANTIOXIDANT IV"). On cards and chips they read better as
 * "Antioxidant IV". Acronyms and anything with a digit ("B12", "R2", "D3") are left alone.
 * Reports and the recon table keep the exact catalog spelling.
 */
export function friendlyName(name: string): string {
  if (!name || name !== name.toUpperCase()) return name;
  return name.replace(/[A-Z0-9]+/g, (word) => {
    // Single letters ("HEP A+B", "VIT C") and anything with a digit keep their capitals.
    if (word.length === 1 || ACRONYMS.has(word) || /\d/.test(word)) return word;
    return word[0] + word.slice(1).toLowerCase();
  });
}

/** Customer names often arrive in capitals; keep them as typed but trim runs of spaces. */
export function tidy(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Hide NRIC-looking numbers in text shown back on screen ("850312-10-5521" -> "******-**-5521").
 * Display only: the server does its own masking and redaction before storing or sending anything.
 */
export function maskIdsForDisplay(text: string): string {
  return text.replace(/\b(\d{6})(-?)(\d{2})(-?)(\d{4})\b/g, (_m, _a, d1: string, _b, d2: string, last: string) => `******${d1}**${d2}${last}`);
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat("en-MY").format(n);
}
