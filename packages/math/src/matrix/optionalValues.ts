// Two lists either of which may be absent, compared by their values.
import { sameValues } from './matrixElements.ts'

/** Whether `a` and `b` are one: both absent, the same list, or both held with the same values,
 *  each `===` (`sameValues`). */
export const sameOptionalValues = <T>(
  a: ArrayLike<T> | null | undefined,
  b: ArrayLike<T> | null | undefined,
) => a === b || (!!a && !!b && sameValues(a, b))
