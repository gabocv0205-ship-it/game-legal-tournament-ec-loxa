type PageResult<T> = { data: T[] | null; error: { message: string } | null };

// Each query must use a unique, stable order so page boundaries cannot repeat rows.
export async function readAllRows<T>(readPage: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<PageResult<T>> {
  const rows: T[] = [];
  const pageSize = 500;
  for (;;) {
    const { data, error } = await readPage(rows.length, rows.length + pageSize - 1);
    if (error) return { data: null, error };
    if (!data?.length) return { data: rows, error: null };
    rows.push(...data);
  }
}
