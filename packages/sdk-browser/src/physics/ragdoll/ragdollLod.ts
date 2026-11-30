/**
 * The ragdolls' level of detail: of the
 * ragdolls the page asks to simulate (`'active'`, `'limp'`), the nearest `budget` to the eye
 * within `reach` are simulated; the others are let go (`Ragdoll.demoted`) — an `'active'` one moved
 * by the animation, a `'limp'` one asleep where it lies (`ragdollMade.ts` `sentMode`) — until they
 * are among them again. An `'active'` one off its feet keeps the place it has before any that
 * stands nearer (`keeps`). One pass a frame, sorted in place: nothing allocates.
 */
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { showsBodies, type Made } from './ragdollMade.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The ragdolls asked to simulate, nearest first, and each one's distance to the eye: kept from
 *  frame to frame, never shrunk, so a frame grows nothing; each slot let go of once read, so it
 *  keeps no ragdoll past the frame. */
const order: (Made | null)[] = frameRecord([])
let distances = new Float64Array(16)
/** Whether each one of `order` keeps its place (`keeps`), 1 or 0. */
let kept = new Uint8Array(16)

/** What the module tells of a body its feet no longer hold up: stepping to catch itself, off its
 *  balance, its hands out for the ground, down. */
const OFF_ITS_FEET =
  RAGDOLL_STATUS.stumbling | RAGDOLL_STATUS.lost | RAGDOLL_STATUS.braced | RAGDOLL_STATUS.fallen

/** What the module may tell of a body that stands where its animation holds it: its rest. */
const AT_REST = RAGDOLL_STATUS.asleep | RAGDOLL_STATUS.rested

/** Whether `made` stands on its clip: an `'active'` ragdoll the module tells nothing of but its
 *  rest — not one its get-up set on its ground (`Made.grounded`), whose bodies lie under where its
 *  animation stands. Its body sways round where its animation stands, and a shove moves it for
 *  some frames before the module tells its balance lost: measured at its body, either put it
 *  behind a neighbour as near the eye, which took its place for a frame — and the animation,
 *  moving it again, undid its fall. It is measured where its animation stands. */
const onItsClip = (made: Made) =>
  made.ragdoll.mode === 'active' && !made.grounded && (made.ragdoll._status & ~AT_REST) === 0

/** Whether `made` keeps its place in the budget whoever stands nearer the eye, while the eye's
 *  reach holds it: an `'active'` ragdoll simulated at the last frame and off its feet. Let go of,
 *  it is moved by the animation from the next frame — back on its clip, standing, its fall undone
 *  —, and a ragdoll shoved moves away from the eye that shoved it, behind the next one: without
 *  this a crowd knocked down stood again one frame later. A `'limp'` one let go of sleeps where it
 *  lies: it keeps none. */
const keeps = (made: Made) =>
  !made.demoted && made.ragdoll.mode === 'active' && (made.ragdoll._status & OFF_ITS_FEET) !== 0

/** Sets which of `list` are let go of, for an eye at `eye` seeing as far as `reach`. */
export function demote(
  list: readonly Made[],
  eye: ArrayLike<number>,
  reach: number,
  budget: number,
) {
  let count = 0
  if (distances.length < list.length) {
    distances = new Float64Array(list.length * 2)
    kept = new Uint8Array(list.length * 2)
  }
  for (const made of list) {
    if (made.ragdoll.mode === 'animated') {
      made.demoted = made.ragdoll._demoted = false
      continue
    }
    // Where its root stands: its body while that is what it shows (`showsBodies`) — simulated, or
    // set on its ground by its get-up —, else the animation's place; and the animation's place too
    // for one that stands on its clip (`onItsClip`).
    const bodies = showsBodies(made.mode, made.grounded) && !onItsClip(made)
    const root = made.pose.part(0, bodies).p
    const distance = length3(root[0] - eye[0], root[1] - eye[1], root[2] - eye[2])
    // Insertion into the sorted order — those that keep their place first, each nearest first —:
    // a few dozen at most.
    // Past the eye's reach it is let go of whatever it does: it holds no place a nearer one takes.
    const keep = distance <= reach && keeps(made) ? 1 : 0
    let at = count++
    while (
      at > 0 &&
      (kept[at - 1] < keep || (kept[at - 1] === keep && distances[at - 1] > distance))
    ) {
      order[at] = order[at - 1]
      distances[at] = distances[at - 1]
      kept[at] = kept[at - 1]
      at--
    }
    order[at] = made
    distances[at] = distance
    kept[at] = keep
  }
  for (let i = 0; i < count; i++) {
    const made = order[i]!
    made.demoted = made.ragdoll._demoted = i >= budget || distances[i] > reach
    order[i] = null
  }
}
