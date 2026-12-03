/**
 * A LIST WRITTEN INTO A CALL'S ARGUMENTS, without the spread: `push(...items)`, `Math.max(...values)`
 * and their kin put every item on the stack as one argument, and a list past about 100,000 items
 * throws "Maximum call stack size exceeded" (V8). Each function here walks its list instead, so a
 * list of any length passes; the lint refuses the spread into these calls (`eslint.config.ts`).
 */

/** What a list is read from: an array or a typed array by index, anything else by its iterator. */
export type ListSource<T> = ArrayLike<T> | Iterable<T>

const indexed = <T>(source: ListSource<T>): source is ArrayLike<T> =>
  typeof (source as ArrayLike<T>).length === 'number'

/** `target.push(...source)` for a `source` of any length: its items appended in order; the new
 *  length, as `push` answers. */
export function appendAll<T>(target: T[], source: ListSource<T>) {
  if (indexed(source)) for (let k = 0, n = source.length; k < n; k++) target.push(source[k])
  else for (const item of source) target.push(item)
  return target.length
}

/** Every item of `list` let go — written `undefined` —, its length and store kept: an array
 *  emptied by `length = 0` gives its store back, which the next write makes again. For a list a
 *  frame refills in place by index, its items not held past their use. */
export function letGoAll<T>(list: T[]) {
  for (let k = 0; k < list.length; k++) list[k] = undefined as T
}

/** `target.splice(start, removed, ...items)` for `items` of any length: the same start and count
 *  (a negative start counts from the end, each clamped as `splice` clamps), the removed items. */
export function spliceAll<T>(target: T[], start: number, removed: number, items: ListSource<T>) {
  const tail = target.splice(start)
  const gone = tail.splice(0, removed)
  appendAll(target, items)
  appendAll(target, tail)
  return gone
}

/** `Math.max(...values)` for `values` of any length: -Infinity for none, NaN where one is. */
export function maxOf(values: ListSource<number>) {
  let most = -Infinity
  if (indexed(values))
    for (let k = 0, n = values.length; k < n; k++) most = Math.max(most, values[k])
  else for (const value of values) most = Math.max(most, value)
  return most
}

/** `Math.min(...values)` for `values` of any length: Infinity for none, NaN where one is. */
export function minOf(values: ListSource<number>) {
  let least = Infinity
  if (indexed(values))
    for (let k = 0, n = values.length; k < n; k++) least = Math.min(least, values[k])
  else for (const value of values) least = Math.min(least, value)
  return least
}
