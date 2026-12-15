export type Doctor = {
  id: number;
  name: string;
  /** Hue token name (see globals.css [data-hue]). */
  color: string;
  sortOrder: number;
  active: boolean;
};

export type Treatment = {
  code: string;
  name: string;
  category: string;
  requiresDo: boolean;
  productCodes: string[];
  relatedProductCodes: string[];
  active: boolean;
  notes: string;
  source: string;
  /** Normalised ways staff write this treatment. */
  aliases: string[];
};

export const DOCTOR_HUES = ["sky", "teal", "violet", "amber", "rose", "emerald", "indigo", "orange", "slate"] as const;

/** Category -> hue, so treatment chips of one family look alike. */
export function categoryHue(category: string): string {
  const c = category.toLowerCase();
  if (c.includes("add-on")) return "teal";
  if (c.includes("drip") || c.includes("iv")) return "sky";
  if (c.includes("inject")) return "indigo";
  if (c.includes("vaccine")) return "emerald";
  if (c.includes("regen")) return "violet";
  if (c.includes("aesthetic")) return "rose";
  if (c.includes("consult")) return "slate";
  if (c.includes("test")) return "amber";
  if (c.includes("therapy")) return "orange";
  return "slate";
}
