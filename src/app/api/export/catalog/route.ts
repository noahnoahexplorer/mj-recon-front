import ExcelJS from "exceljs";

import { getSessionUser } from "@/features/auth/session";
import { listTreatments } from "@/features/reference/queries";

/**
 * The treatment master as Excel, in the layout the import accepts: download it, edit it, and
 * drop it back into "Import a file".
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response("Please sign in.", { status: 401 });

  const treatments = await listTreatments();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("treatments");
  ws.columns = [
    { header: "code", width: 16 },
    { header: "name", width: 36 },
    { header: "category", width: 16 },
    { header: "requires_do", width: 12 },
    { header: "product_codes", width: 22 },
    { header: "related_product_codes", width: 22 },
    { header: "aliases", width: 70 },
    { header: "notes", width: 50 },
  ];
  for (const t of [...treatments].sort((a, b) => a.code.localeCompare(b.code))) {
    ws.addRow([
      t.code,
      t.name,
      t.category,
      t.requiresDo ? 1 : 0,
      t.productCodes.join(";"),
      t.relatedProductCodes.join(";"),
      [...t.aliases].sort().join(";"),
      t.notes,
    ]);
  }
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const bytes = await wb.xlsx.writeBuffer();
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="treatment_master.xlsx"',
      "cache-control": "no-store",
    },
  });
}
