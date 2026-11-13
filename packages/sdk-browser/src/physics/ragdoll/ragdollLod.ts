/**
 * The ragdolls' level of detail, as Unreal's significance manager and physics LOD do: of the
 * ragdolls the page asks to simulate (`'active'`, `'limp'`), the nearest `budget` to the eye
 * within `reach` are simulated; the others are let go (`Ragdoll.demoted`) — an `'active'` one moved
 * by the animation, a `'limp'` one asleep where it lies (`ragdollMade.ts` `sentMode`) — until they
 * are among them again. One pass a frame, sorted in place: nothing allocates.
 */
import { length3 } from '../../../../math/src/vector/vector.ts'
import { RAGDOLL_MODE } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Made } from './ragdollMade.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The ragdolls asked to simulate, nearest first, and each one's distance to the eye: kept from
 *  frame to frame, never shrunk, so a frame grows nothing; each slot let go of once read, so it
 *  keeps no ragdoll past the frame. */
const order: (Made | null)[] = frameRecord([])
let distances = new Float64Array(16)

/** Sets which of `list` are let go of, for an eye at `eye` seeing as far as `reach`. */
export function demote(
  list: readonly Made[],
  eye: ArrayLike<number>,
  reach: number,
  budget: number,
) {
  let count = 0
  if (distances.length < list.length) distances = new Float64Array(list.length * 2)
  for (const made of list) {
    if (made.ragdoll.mode === 'animated') {
      made.demoted = made.ragdoll._demoted = false
      continue
    }
    // Where its root stands: its body, simulated, else the animation's place.
    const root = made.pose.part(0, made.mode !== RAGDOLL_MODE.animated).p
    const distance = length3(root[0] - eye[0], root[1] - eye[1], root[2] - eye[2])
    // Insertion into the sorted order: a few dozen at most.
    let at = count++
    while (at > 0 && distances[at - 1] > distance) {
      order[at] = order[at - 1]
      distances[at] = distances[at - 1]
      at--
    }
    order[at] = made
    distances[at] = distance
  }
  for (let i = 0; i < count; i++) {
    const made = order[i]!
    made.demoted = made.ragdoll._demoted = i >= budget || distances[i] > reach
    order[i] = null
  }
}
