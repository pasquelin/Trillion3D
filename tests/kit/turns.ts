/** `count` turns of the event loop, each a task (`setImmediate`): the promises, the immediates and
 *  the answers a step let go run their course meanwhile. */
export async function turns(count: number) {
  for (let turn = 0; turn < count; turn++) await new Promise<void>((next) => setImmediate(next))
}

/** `f` on each item of `items`, one after the other: each awaited before the next starts (one GPU
 *  world at a time), its results in the items' order. */
export async function inTurn<T, R>(items: readonly T[], f: (item: T) => Promise<R>) {
  const results: R[] = []
  for (const item of items) results.push(await f(item))
  return results
}
