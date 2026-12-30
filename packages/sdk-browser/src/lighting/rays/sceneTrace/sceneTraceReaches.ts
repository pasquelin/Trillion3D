import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { NODE_SET_AT } from '../../../../../sdk-core/src/lighting/rayTracingDeformationNodes.ts'
import { linearPartIdentityDistanceSq } from '../../../../../math/src/matrix/singular.ts'
import { maxStretch } from '../../../../../math/src/projection/projectionOracles.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import { POSE_AT } from './sceneTracePoseLayout.ts'

/**
 * HOW FAR A POSE MOVES THE TRIANGLES UNDER EACH NODE OF A DEFORMED TREE (#1867), measured once a pose on the CPU for each set the nodes
 * share (`nodeSetsOf`: a few hundred whatever the triangles), so that the walk reads
 * one float a node (`stNodeReach`) and grows each box by it alone: the joints of the set carry the vertices they weigh at most as
 * far as each one's reach, and stretch the targets' moves at most by each one's stretch (`jointReaches`); a vertex the blend leaves in
 * place (its weights total no more than zero, `NODE_SET_AT.loose`) moves by its targets unstretched; the waves carry every vertex as far as the pose's wave reach. A node no farther than the whole pose
 * (`POSE_AT.reach`), nor nearer than what can be known: a bank's track not measured yet (`trackReaches.ts`) and a set naming a joint past the
 * pose's palette (which the blend reads as its last) reach as far as the whole pose.
 */

/** The floats of a joint's reach in `jointReaches`'s answer: how far it carries the vertices of its ball (`reach`), and how far it
 *  stretches a move the targets made (`stretch`). */
export const JOINT_REACH = { reach: 0, stretch: 1, floats: 2 } as const

/** A bound in `f32` rounded up: an `f32` under the bound would let a box fall short of a triangle. */
export const ROUND_UP = 1 + 2 ** -16

/**
 * The reach of each joint of the pose at `o` of `floats` (its palette written by the CPU), into `out` (`JOINT_REACH` floats a joint,
 * grown when short; the array that holds them answered): a joint moves a vertex of its ball at rest (`balls`,
 * `RayTracingDeformation.balls`: centre `c`, radius `r`) by at most |M·c − c| + ‖A − I‖·r (`A` its linear part, `M` the joint, the
 * Frobenius norm, as `paletteReach`), and stretches a move by at most its largest stretch (`maxStretch`). A joint past the balls weighs
 * no vertex: it reaches nothing.
 */
export function jointReaches(
  floats: Float32Array,
  o: number,
  balls: Float32Array,
  out: Float32Array,
) {
  const joints = wordsOf(floats)[o + POSE_AT.joints]
  const reaches =
    out.length < joints * JOINT_REACH.floats
      ? new Float32Array(2 * joints * JOINT_REACH.floats)
      : out
  for (let j = 0; j < joints; j++) {
    const at = j * JOINT_REACH.floats,
      m = o + POSE_AT.palette + j * PALETTE_FLOATS
    const r = balls[4 * j + 3]
    reaches[at + JOINT_REACH.stretch] = maxStretch(floats, m) * ROUND_UP
    if (!(r >= 0)) {
      reaches[at + JOINT_REACH.reach] = 0
      continue
    }
    let moved = 0
    for (let row = 0; row < 3; row++) {
      const r4 = m + 4 * row
      const p =
        floats[r4] * balls[4 * j] +
        floats[r4 + 1] * balls[4 * j + 1] +
        floats[r4 + 2] * balls[4 * j + 2] +
        floats[r4 + 3]
      moved += (p - balls[4 * j + row]) ** 2
    }
    reaches[at + JOINT_REACH.reach] =
      (Math.sqrt(moved) + Math.sqrt(linearPartIdentityDistanceSq(floats, m)) * r) * ROUND_UP
  }
  return reaches
}

/** The floats of each tree's sets, made once a tree: a pose's image reads them making nothing. */
const SET_FLOATS = new WeakMap<Uint32Array, Float32Array>()
function floatsOf(sets: Uint32Array) {
  let floats = SET_FLOATS.get(sets)
  if (!floats)
    SET_FLOATS.set(sets, (floats = new Float32Array(sets.buffer, sets.byteOffset, sets.length)))
  return floats
}

/** How far a pose moves the triangles under the nodes whose set begins at `set` of `sets`, `posed` its joints and their reaches
 *  `reaches` (`jointReaches`), `weighed` its targets and their weights from `weights` of `floats`, `waves` its wave reach: `NaN` where
 *  the set names a joint past the pose's palette. */
function setReach(
  floats: Float32Array,
  posed: number,
  weighed: number,
  weights: number,
  waves: number,
  sets: Uint32Array,
  setFloats: Float32Array,
  set: number,
  reaches: Float32Array,
) {
  const joints = sets[set + NODE_SET_AT.joints],
    targets = sets[set + NODE_SET_AT.targets]
  let most = 0,
    stretch = sets[set + NODE_SET_AT.loose] || !joints || !posed ? 1 : 0
  for (let k = 0; posed && k < joints; k++) {
    const joint = sets[set + NODE_SET_AT.items + k]
    if (joint >= posed) return NaN
    most = Math.max(most, reaches[joint * JOINT_REACH.floats + JOINT_REACH.reach])
    stretch = Math.max(stretch, reaches[joint * JOINT_REACH.floats + JOINT_REACH.stretch])
  }
  let moved = 0
  for (let k = 0; k < targets; k++) {
    const at = set + NODE_SET_AT.items + joints + 2 * k
    if (sets[at] < weighed) moved += Math.abs(floats[weights + sets[at]]) * setFloats[at + 1]
  }
  return (most + stretch * moved + waves) * ROUND_UP
}

/**
 * Writes, from `at` of `floats`, how far the pose at `o` moves the triangles under the nodes of each of the `count` sets of `sets`
 * (`RayTracingDeformation.nodeSets`), its joints' reaches `reaches` (`jointReaches`; none where they are not known):
 * each no farther than the whole pose, as far as the whole pose where it cannot be told nearer.
 */
export function writeSetReaches(
  floats: Float32Array,
  o: number,
  at: number,
  count: number,
  sets: Uint32Array,
  reaches: Float32Array | undefined,
) {
  const whole = floats[o + POSE_AT.reach]
  if (!reaches) {
    floats.fill(whole, at, at + count)
    return
  }
  const words = wordsOf(floats)
  const posed = words[o + POSE_AT.joints],
    weighed = words[o + POSE_AT.targets],
    weights = o + POSE_AT.palette + posed * PALETTE_FLOATS,
    waves = floats[o + POSE_AT.waveReach]
  const setFloats = floatsOf(sets)
  for (let n = 0; n < count; n++) {
    const reach = setReach(
      floats,
      posed,
      weighed,
      weights,
      waves,
      sets,
      setFloats,
      sets[n],
      reaches,
    )
    floats[at + n] = reach <= whole ? reach : whole
  }
}
