import { hasBit } from '../../../../math/src/scalar/bits.ts'
import { VIEW_ROLES } from './names.ts'

// The names read back from the integers the frame path records (`names.ts`): built only where a
// name is shown — the readers, the traces of a session that asks for them —, so none of it is the
// core's.

/** A view's name among the views drawn beside the main one (`TimeWindow.gpu.views`): its role and
 *  its index among the views of that role, `pageView 0`. */
export const viewName = (role: number, index: number) => `${VIEW_ROLES[role]} ${index}`

/** The name at `at` of `names`, `null` past them (-1 none). */
export const nameAt = <N extends string>(names: readonly N[], at: number) =>
  at >= 0 && at < names.length ? names[at] : null

/** The names whose bit is set in the bit set at word `base` of `words` (`hasBit`), in their order. */
export const bitNames = <N extends string>(
  names: readonly N[],
  words: ArrayLike<number>,
  base = 0,
) => names.filter((_, at) => hasBit(words, at, base))
