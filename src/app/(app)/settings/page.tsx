import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/misc";
import { requirePerm } from "@/features/auth/session";
import { getSettingsOverrides } from "@/features/reference/engine";
import { listDoctors } from "@/features/reference/queries";
import { getRoomRules, listRooms } from "@/features/rooms/queries";
import { SettingsView, type RuleValues } from "@/features/settings/components/settings-view";
import { aiEnabled, aiModel } from "@/lib/ai/client";
import { DEFAULT_SETTINGS } from "@/lib/engine";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5 px-4 py-5 sm:px-6" aria-busy="true" aria-label="Loading settings">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-96 rounded-xl" />
        </div>
      }
    >
      <SettingsData />
    </Suspense>
  );
}

async function SettingsData() {
  await requirePerm("admin");
  const [doctors, overrides, rooms, roomRules] = await Promise.all([
    listDoctors(),
    getSettingsOverrides(),
    listRooms(),
    getRoomRules(),
  ]);
  const defaults: RuleValues = {
    homeDocPrefixes: DEFAULT_SETTINGS.homeDocPrefixes,
    outOfScopeTags: DEFAULT_SETTINGS.outOfScopeTags,
    otherOutletKeywords: DEFAULT_SETTINGS.otherOutletKeywords,
    treatmentProductPrefixes: DEFAULT_SETTINGS.treatmentProductPrefixes,
    matchLateDays: DEFAULT_SETTINGS.matchLateDays,
    matchEarlyDaysSingle: DEFAULT_SETTINGS.matchEarlyDaysSingle,
    matchEarlyDaysPackage: DEFAULT_SETTINGS.matchEarlyDaysPackage,
    duplicateWindowDays: DEFAULT_SETTINGS.duplicateWindowDays,
  };
  return (
    <SettingsView
      doctors={doctors}
      rooms={rooms}
      roomRules={roomRules}
      defaults={defaults}
      rules={{ ...defaults, ...overrides }}
      ai={{ enabled: aiEnabled(), model: aiModel(), parseModel: aiModel("parse") }}
    />
  );
}
