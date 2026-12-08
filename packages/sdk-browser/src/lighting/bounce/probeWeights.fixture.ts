import { nearly } from '../../../../math/src/float/near.fixture.ts'

/** Whether the probe weights `a` are `b`'s, as many and each within a billionth. */
export const weightsNear = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x, i) => nearly(x, b[i]!))
