import "server-only";

type Page<T> = { data: T[] | null; error: { message: string } | null };

/**
 * The API returns at most `max_rows` rows per request (1000 by default), so anything that can
 * grow (appointments in a long range, DO lines of a year) is read page by page.
 *
 * `query(from, to)` must return a builder with a stable ORDER BY and `.range(from, to)` applied.
 */
export async function fetchAll<T>(
  query: (from: number, to: number) => PromiseLike<Page<T>>,
  pageSize = 1000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}
