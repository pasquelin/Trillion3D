import type { MeshFieldState } from './meshFieldScene.ts'
import type { RefinedCopies } from './objectTakes.ts'

/**
 * THE BOX OF WHAT THE WORLD FIELD HOLDS, which a march ends past (`globalTraceWgsl.ts`): grown to each region the
 * scene names, taken again from the placements that stand once every clipmap was composited whole.
 */

export interface HeldBox {
  /** Low then high corner, centimetres; none while the scene holds no placement. */
  box: Float64Array | undefined
  /** Whether it grew since it was last taken from the placements that stand. */
  grew: boolean
}

/** The box of nothing, which any box it grows to replaces. */
const EMPTY = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]

/** `held` grown to the box at `at` of `boxes`. */
function growTo(held: Float64Array, boxes: ArrayLike<number>, at: number) {
  for (let k = 0; k < 3; k++) {
    held[k] = Math.min(held[k], boxes[at + k])
    held[3 + k] = Math.max(held[3 + k], boxes[at + 3 + k])
  }
}

/** Grows `held` to the box at `at` of `boxes`: one the field holds, or is to hold. */
function growHeld(held: HeldBox, boxes: ArrayLike<number>, at: number) {
  growTo((held.box ??= Float64Array.from(EMPTY)), boxes, at)
  held.grew = true
}

/** `refined`, the copies it hands growing `held`: those of a mesh whose first field landed name no region. */
export const holdRefined = (held: HeldBox, refined: RefinedCopies | undefined) =>
  refined &&
  ((mark: Parameters<RefinedCopies>[0]) =>
    refined((copy) => {
      growHeld(held, copy.box, 0)
      mark(copy)
    }))

/** Grows `held` to the regions the scene names this frame: a placement names its box as it comes, moves or goes, so none stands
 *  out of it, nor does what the field still holds of one that left. It starts again from a scene that holds nothing. */
export function holdPlacements(
  held: HeldBox,
  { modified, objects }: Pick<MeshFieldState, 'modified' | 'objects'>,
) {
  if (objects === 0) {
    held.box = undefined
    return
  }
  for (let cache = 0; cache < modified.length; cache++) {
    const boxes = modified[cache]
    for (let at = 0; at < boxes.length; at += 6) growHeld(held, boxes, at)
  }
}

/** Takes `held` again from the placements that stand, once every clipmap was composited whole: the field holds nothing else.
 *  Where no region was named since it last did, it walks no placement. */
export function holdStanding(held: HeldBox, { placements }: Pick<MeshFieldState, 'placements'>) {
  const { box } = held
  if (!box || !held.grew) return
  box.set(EMPTY)
  for (let at = 0; at < placements.length; at++) growTo(box, placements[at].box, 0)
  held.grew = false
}
