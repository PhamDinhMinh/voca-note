/**
 * Calls `worker` for every item, with at most `limit` calls in flight at a
 * time, and resolves when all have settled. A failing call does not stop the
 * others; `worker` is expected to handle its own errors.
 */
export async function forEachWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        await worker(items[index], index);
      } catch {
        // Settled; the worker reports its own failures.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run));
}
