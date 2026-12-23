/** Supabase bir so'rovda ko'pi bilan 1000 qator beradi. Hammasi kerak bo'lsa — bo'lib-bo'lib olamiz */
type Res = { data: unknown[] | null; error: { message?: string } | null };
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<Res>, max = 100_000): Promise<{ data: T[]; error: { message?: string } | null }> {
  const all: T[] = [], step = 1000;
  for (let from = 0; from < max; from += step) {
    const { data, error } = await page(from, from + step - 1);
    if (error) return { data: all, error };
    all.push(...((data as T[]) || []));
    if (!data || data.length < step) break;
  }
  return { data: all, error: null };
}
