/**
 * The steps of a preparation that read nothing of one another, run side by side: on a machine's first
 * visit no shader is compiled yet, and a step that waited for the one before it would keep the cores idle.
 * Every step is waited for, a refused one too: a preparation that gave up at the first refusal would
 * tear down while the others are still writing into what it tears down. The refusal said is the first
 * of the list, whichever came first, as the steps taken in turn said it, and a step that throws at once
 * leaves the others waited for all the same.
 */
export async function sideBySide<T extends readonly unknown[]>(steps: {
  readonly [K in keyof T]: () => T[K] | Promise<T[K]>
}): Promise<T> {
  const settled = await Promise.allSettled(steps.map(async (step) => step()))
  for (const one of settled) if (one.status === 'rejected') throw one.reason
  return settled.map((one) => (one as PromiseFulfilledResult<unknown>).value) as unknown as T
}
