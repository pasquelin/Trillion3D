import assert from 'node:assert/strict'

/** Whether `a` and `b` hold as many numbers, each within `eps` of the other's. */
export const nearAll = (a: ArrayLike<number>, b: ArrayLike<number>, eps: number) =>
  a.length === b.length && Array.from(a).every((value, i) => Math.abs(value - b[i]!) < eps)

/** Each number of `a` within `eps` of `b`'s at its place, refused naming both (and `what`). */
export function assertNear(a: readonly number[], b: readonly number[], eps: number, what = '') {
  const said = `${what && `${what}: `}${a} against ${b}`
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]!) < eps, said))
}
