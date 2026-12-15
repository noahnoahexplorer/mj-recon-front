import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import type { Doctor, Treatment } from "./types";

/** Doctors in schedule order. Read once per request. */
export const listDoctors = cache(async (): Promise<Doctor[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("doctors")
    .select("id, name, color, sort_order, active")
    .order("sort_order")
    .order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((d) => ({
    id: d.id,
    name: d.name,
    color: d.color,
    sortOrder: d.sort_order,
    active: d.active,
  }));
});

/** The whole treatment catalog with aliases (a few dozen rows). Read once per request. */
export const listTreatments = cache(async (): Promise<Treatment[]> => {
  const supabase = await createClient();
  const [treatments, aliases] = await Promise.all([
    supabase
      .from("treatments")
      .select("code, name, category, requires_do, product_codes, related_product_codes, active, notes, source")
      .order("category")
      .order("name"),
    supabase.from("treatment_aliases").select("alias, code").order("alias").limit(5000),
  ]);
  if (treatments.error) throw new Error(treatments.error.message);
  if (aliases.error) throw new Error(aliases.error.message);
  const byCode = new Map<string, string[]>();
  for (const a of aliases.data ?? []) {
    const list = byCode.get(a.code);
    if (list) list.push(a.alias);
    else byCode.set(a.code, [a.alias]);
  }
  return (treatments.data ?? []).map((t) => ({
    code: t.code,
    name: t.name,
    category: t.category,
    requiresDo: t.requires_do,
    productCodes: t.product_codes,
    relatedProductCodes: t.related_product_codes,
    active: t.active,
    notes: t.notes,
    source: t.source,
    aliases: byCode.get(t.code) ?? [],
  }));
});
