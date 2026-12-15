"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { normAlias } from "@/lib/engine";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";

const codeList = z.array(z.string().trim().min(1).max(30)).max(30);

const treatmentSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .regex(/^[A-Za-z0-9_]+$/, "Use letters, digits and underscores only"),
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).default(""),
  requiresDo: z.boolean(),
  productCodes: codeList,
  relatedProductCodes: codeList,
  aliases: z.array(z.string().trim().min(1).max(80)).max(80),
  notes: z.string().trim().max(500).default(""),
  active: z.boolean(),
});

export type TreatmentInput = z.input<typeof treatmentSchema>;

/**
 * Add or change a treatment: its standard name, whether it needs a DO, the DO product codes that
 * prove it, and the ways staff write it. Aliases are normalised the same way the matcher reads
 * text, so "Vit-C  drip" and "vit c drip" are one alias.
 */
export async function saveTreatmentAction(input: TreatmentInput): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail("Your session has ended. Please sign in again.");
  if (!can(user, "admin")) return fail("Only an admin can change the catalog.");

  const parsed = treatmentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const t = parsed.data;
  const aliases = [...new Set(t.aliases.map((a) => normAlias(a)).filter(Boolean))];

  const supabase = await createClient();
  const { error } = await supabase.rpc("upsert_treatment", {
    p_code: t.code.toUpperCase(),
    p_name: t.name.toUpperCase(),
    p_category: t.category,
    p_requires_do: t.requiresDo,
    p_product_codes: [...new Set(t.productCodes.map((c) => c.toUpperCase()))],
    p_related_product_codes: [...new Set(t.relatedProductCodes.map((c) => c.toUpperCase()))],
    p_notes: t.notes,
    p_active: t.active,
    p_aliases: aliases,
  });
  if (error) return fail(describeError(error, "upsert_treatment"));
  refresh();
  return ok();
}
