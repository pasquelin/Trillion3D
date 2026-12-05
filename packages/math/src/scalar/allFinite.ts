/** Whether every number of `values` is finite: `values.every(Number.isFinite)` as a loop, read per
 *  item of a moved frame, where a typed array's `every` pays a builtin call per number. */
export function allFinite(values: ArrayLike<number>) {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false
  return true
}

/** Whether `value` is an array of `length` finite numbers: what a contract takes for a vector, a
 *  colour or a rotation of a set length. */
export const isFiniteTuple = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite)
