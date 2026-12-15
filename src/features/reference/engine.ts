import "server-only";

import { cache } from "react";
import { z } from "zod";

import { Catalog, DEFAULT_SETTINGS, makeSettings, type EngineSettings } from "@/lib/engine";
import { createClient } from "@/lib/supabase/server";
import { listDoctors, listTreatments } from "./queries";

/** The treatment catalog as the engine uses it (name standardisation, product codes). */
export const getCatalog = cache(async (): Promise<Catalog> => {
  const treatments = await listTreatments();
  return new Catalog(
    treatments.map((t) => ({
      code: t.code,
      name: t.name,
      category: t.category,
      requiresDo: t.requiresDo,
      productCodes: t.productCodes,
      relatedProductCodes: t.relatedProductCodes,
      active: t.active,
      notes: t.notes,
    })),
    treatments.flatMap((t) => t.aliases.map((alias) => [alias, t.code] as const)),
  );
});

const stringList = z.array(z.string().trim().min(1)).max(50);
const days = z.number().int().min(0).max(730);

/** The recon rules an admin may override on the Settings page. Everything else stays at the default. */
export const settingsOverridesSchema = z
  .object({
    homeDocPrefixes: stringList,
    outOfScopeTags: stringList,
    otherOutletKeywords: stringList,
    treatmentProductPrefixes: stringList,
    matchLateDays: days,
    matchEarlyDaysSingle: days,
    matchEarlyDaysPackage: days,
    duplicateWindowDays: days,
  })
  .partial();

export type SettingsOverrides = z.infer<typeof settingsOverridesSchema>;

export const getSettingsOverrides = cache(async (): Promise<SettingsOverrides> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("app_settings").select("settings").maybeSingle();
  if (error) throw new Error(error.message);
  const parsed = settingsOverridesSchema.safeParse(data?.settings ?? {});
  return parsed.success ? parsed.data : {};
});

/** Engine settings = bot defaults + admin overrides + the doctor list from the database. */
export const getEngineSettings = cache(async (): Promise<EngineSettings> => {
  const [doctors, overrides] = await Promise.all([listDoctors(), getSettingsOverrides()]);
  const names = doctors.filter((d) => d.active).map((d) => d.name);
  return makeSettings({
    ...overrides,
    doctors: names.length ? names : DEFAULT_SETTINGS.doctors,
  });
});
