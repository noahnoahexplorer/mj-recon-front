import { getSessionUser } from "@/features/auth/session";
import { runReconFor } from "@/features/recon/run";
import { isIsoDate } from "@/lib/dates";
import { buildReconWorkbookFromRows } from "@/lib/engine";

/**
 * The recon as Excel: three flat sheets with the same columns ("To check", "Tally OK",
 * "Not checked"), the appointment on the left and the DO listing line on the right.
 */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Please sign in.", { status: 401 });

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    return new Response("Give a valid period: ?from=YYYY-MM-DD&to=YYYY-MM-DD", { status: 400 });
  }

  const run = await runReconFor(from, to);
  const bytes = await buildReconWorkbookFromRows(run.rows, run.catalog);
  const name = `DO_recon_${from.replaceAll("-", "")}_${to.replaceAll("-", "")}.xlsx`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}
