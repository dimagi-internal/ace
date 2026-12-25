/** Run `work` over every item, at most `limit` at once. A failure does not stop the others; when all
 *  are done it throws one error naming every failure, in the items' order. */
export async function runPool<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const failures: string[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        await work(items[i]);
      } catch (e) {
        failures[i] = e instanceof Error ? e.message : String(e);
      }
    }
  }));
  const said = failures.filter(Boolean);
  if (said.length) throw new Error(said.join('\n'));
}
