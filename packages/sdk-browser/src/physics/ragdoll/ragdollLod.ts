/**
 * The ragdolls' level of detail: of the
 * ragdolls the page asks to simulate (`'active'`, `'limp'`), the nearest `budget` to the eye
 * within `reach` are simulated; the others are let go (`Ragdoll.demoted`) — an `'active'` one moved
 * by the animation, a `'limp'` one asleep where it lies (`ragdollMade.ts` `sentMode`) — until they
 * are among them again. An `'active'` one off its clip keeps the place it has before any that
 * stands nearer (`keeps`). One pass a frame, sorted in place: nothing allocates.
 */
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { showsBodies, type Made } from './ragdollMade.ts'
import { keptDown } from './ragdollGetUp.ts'
import { OFF_ITS_FEET } from './ragdollPerform.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The ragdolls asked to simulate, in order, and each one's key: its distance to the eye, below
 *  zero for one that keeps its place (`keeps`). Kept from frame to frame, never shrunk, so a
 *  frame grows nothing; each slot let go of once read, so it keeps no ragdoll past the frame. */
const order: (Made | null)[] = frameRecord([])
let keys = new Float64Array(16)

/** What the module tells of a body that is not where its animation holds it: off its feet
 *  (`OFF_ITS_FEET`), stepping to catch itself, its hands out for the ground, held back at an
 *  edge, going over a wall, afloat. */
const OFF_ITS_CLIP =
  OFF_ITS_FEET |
  RAGDOLL_STATUS.stumbling |
  RAGDOLL_STATUS.braced |
  RAGDOLL_STATUS.teetering |
  RAGDOLL_STATUS.overWall |
  RAGDOLL_STATUS.floating

/** Whether `made` stands on its clip: `'active'`, not set on its ground by its get-up
 *  (`Made.grounded`), told nothing that takes it off it (`OFF_ITS_CLIP`). Its body sways, and a
 *  shove moves it frames before its balance is told lost: measured at its body, it would fall
 *  behind a neighbour as near, be let go of, and stand again. So it is measured where its
 *  animation stands. */
const onItsClip = (made: Made) =>
  made.ragdoll.mode === 'active' && !made.grounded && (made.ragdoll._status & OFF_ITS_CLIP) === 0

/** What the module tells of a body down and at rest after its fall. */
const AT_REST = RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested

/** Whether `made` lies at rest, kept down (`keptDown`): its get-up off, an act that keeps it down
 *  held (a curl, a knock-out), or a body with nothing to stand on. It lies for as long as the page
 *  leaves it so, and no step of the simulation is to move it meanwhile. */
const keptDownAtRest = ({ ragdoll }: Made) =>
  (ragdoll._status & AT_REST) === AT_REST && keptDown(ragdoll)

/** Whether `made` keeps its place whoever stands nearer the eye, within its reach: `'active'`,
 *  simulated at the last frame, off its clip. Let go of, the animation would stand it up again,
 *  and a ragdoll shoved moves away from the eye, behind the next one. A `'limp'` one let go of
 *  sleeps where it lies: it keeps none; nor does one kept down at rest (`keptDownAtRest`), which
 *  would hold its place from every one nearer for as long as it lies. */
const keeps = (made: Made) =>
  !made.demoted &&
  made.ragdoll.mode === 'active' &&
  (made.ragdoll._status & OFF_ITS_CLIP) !== 0 &&
  !keptDownAtRest(made)

/** Sets which of `list` are let go of, for an eye at `eye` seeing as far as `reach`. */
export function demote(
  list: readonly Made[],
  eye: ArrayLike<number>,
  reach: number,
  budget: number,
) {
  let count = 0
  if (keys.length < list.length) keys = new Float64Array(list.length * 2)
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
    // Past the eye's reach it is let go of whatever it does: it holds no place a nearer one takes.
    // One that keeps its place sorts by a key below zero, nearest lowest: before all others, and
    // within the reach the last pass reads.
    const key = distance <= reach && keeps(made) ? -1 / (1 + distance) : distance
    // Insertion into the sorted order: a few dozen at most.
    let at = count++
    while (at > 0 && keys[at - 1] > key) {
      order[at] = order[at - 1]
      keys[at] = keys[at - 1]
      at--
    }
    order[at] = made
    keys[at] = key
  }
  for (let i = 0; i < count; i++) {
    const made = order[i]!
    made.demoted = made.ragdoll._demoted = i >= budget || keys[i] > reach
    order[i] = null
  }
}
