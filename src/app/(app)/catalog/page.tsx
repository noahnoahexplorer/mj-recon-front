import type { Metadata } from "next";
import { Suspense } from "react";

import { TableSkeleton } from "@/components/table-skeleton";
import { requireUser } from "@/features/auth/session";
import { CatalogView } from "@/features/catalog/components/catalog-view";
import { listTreatments } from "@/features/reference/queries";

export const metadata: Metadata = { title: "Catalog" };

export default function CatalogPage() {
  return (
    <Suspense fallback={<TableSkeleton label="Loading the catalog" />}>
      <CatalogData />
    </Suspense>
  );
}

async function CatalogData() {
  await requireUser();
  return <CatalogView treatments={await listTreatments()} />;
}
