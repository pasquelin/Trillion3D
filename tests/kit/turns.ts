/** `count` turns of the event loop, each a task (`setImmediate`): the promises, the immediates and
 *  the answers a step let go run their course meanwhile. */
export async function turns(count: number) {
  for (let turn = 0; turn < count; turn++) await new Promise<void>((next) => setImmediate(next))
}

/** A millisecond of the event loop's timers: what a step asked of the device lands meanwhile. */
export const aMillisecond = () => new Promise<void>((land) => setTimeout(land, 1))

/** `step` of `args` awaited until `done` holds, `tries` times at most: `done` read before each
 *  step, never after the last try; `args` read once, before the first. */
export async function stepUntil<A extends unknown[]>(
  done: () => unknown,
  tries: number,
  step: (...args: A) => unknown,
  ...args: A
) {
  for (let at = 0; at < tries && !done(); at++) await step(...args)
}

/** `count` microtask turns, none of the event loop's tasks: what a chain of promises a step started
 *  settles within as many awaits runs, while its immediates and timers wait. */
export async function microtaskTurns(count: number) {
  for (let turn = 0; turn < count; turn++) await Promise.resolve()
}

/** `f` on each item of `items`, one after the other: each awaited before the next starts (one GPU
 *  world at a time), its results in the items' order. */
export async function inTurn<T, R>(items: readonly T[], f: (item: T) => Promise<R>) {
  const results: R[] = []
  for (const item of items) results.push(await f(item))
  return results
}
