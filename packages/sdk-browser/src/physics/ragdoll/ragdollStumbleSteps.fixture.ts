// What ragdollStumbleSteps.test.ts and ragdollStumbleStepsHard.test.ts read of a standing body
// shoved on its trunk: `shoved` runs the shove and tells its steps, its balance and its trunk.
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { angleOf, HUMANOID, lineOf, lowestOf, UP, WAYS } from './ragdollBehaviour.fixture.ts'
import { at, frames, trunkOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { shod, standingBody } from './ragdollBehaviourShot.fixture.ts'
import {
  flatGap,
  motionOf,
  solesHeight,
  solesOf,
  stepsOf,
} from './ragdollBehaviourStand.fixture.ts'
import { capsuleEnds, edgeBody } from './ragdollEdgeBody.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** How hard it is shoved, its legs a second (a row's shove's measure): what a person takes a step
 *  or two for, and a hard shove a few steps catch. */
export const PUSH = 1
export const HARD = 1.6
/** A shove past what one step catches from its hip, short of what its strides could — some
 *  1.8 m/s on the humanoid, its capture point 0.6 m past its centre. */
export const HARDER = 2
/** Seconds it is watched after the shove. */
const WATCH = 5
/** The frames after the shove its centre's speed is read against the shove's. */
export const FELT = 3
/** The ways it is shoved. */
export const SIDES = [
  ['front', WAYS.front],
  ['back', WAYS.back],
  ['left', WAYS.left],
  ['right', WAYS.right],
] as const

/** Where the lower end of part `k`'s capsule's line stands now — the end its line runs down to
 *  (`capsuleEnds`) —: a calf's at its ankle. */
function lowerEnd(ragdoll: Ragdoll, k: number) {
  const [along, against] = capsuleEnds(ragdoll, k)
  return lineOf(ragdoll, k).y < 0 ? along : against
}

/** How far apart `ragdoll`'s soles stand across up, metres: their capsules' lower ends. */
function apartOf(ragdoll: Ragdoll) {
  const [a, b] = solesOf(ragdoll)
  return flatGap(lowerEnd(ragdoll, a), lowerEnd(ragdoll, b))
}

/** A sole's rounding, metres: its capsule's radius. */
export const roundingOf = (ragdoll: Ragdoll) => ragdoll.asset.parts[solesOf(ragdoll)[0]].radius

/** How far `p` stands from the line between `a` and `b` across up, metres: from the hull of two
 *  soles' ends. */
function offLine(p: Vector3, a: Vector3, b: Vector3) {
  const along = new Vector3(b.x - a.x, 0, b.z - a.z)
  const onto = new Vector3(p.x - a.x, 0, p.z - a.z).dot(along) / Math.max(along.lengthSq(), 1e-12)
  const share = Math.max(0, Math.min(1, onto))
  return flatGap(p, new Vector3(a.x + along.x * share, 0, a.z + along.z * share))
}

/**
 * What tells the step that closes `ragdoll`'s stance from one that catches it (`closeStance`), made
 * as it stands before a shove, its tuning `tuning` over the defaults: `read` each frame, its
 * centre's motion (`motion`), its capture point over `ground` and its soles' lower ends then; how
 * far from the line between those ends its capture point stood at the `i`-th frame read (`offAt`),
 * m; and the most a step that closes leaves it there (`holds`): its sole's rounding and the most
 * its trunk brings back, its lever (`edgeBody`). A catch leaves with that point past what they
 * hold.
 */
export function closerOf(ragdoll: Ragdoll, ground: number, tuning?: RagdollTuningPatch) {
  const soles = solesOf(ragdoll),
    motion = motionOf(ragdoll)
  const captures: Vector3[] = [],
    ends: Vector3[][] = []
  return {
    motion,
    holds: roundingOf(ragdoll) + edgeBody(ragdoll, { tuning }).trunkLever,
    read() {
      motion.read()
      captures.push(motion.capture(ground))
      ends.push(soles.map((k) => lowerEnd(ragdoll, k)))
    },
    offAt: (i: number) => offLine(captures[i], ends[i][0], ends[i][1]),
  }
}

/**
 * The humanoid standing — on its calves' ends, or of `asset` (`shod`: on feet) —, its tuning
 * `tuning` over the defaults, shoved on its trunk along `way` at
 * `speed` of its legs a second — its whole mass at that speed (`shove`) — and watched `WATCH` s:
 * its steps landed, the frames the shove came, its last step landed and it last stumbled, whether
 * it stumbled and lost its balance and when, how far its trunk leaned from upright each frame
 * after the shove, the frames before any loss with no sole within `body.touchGap` of the ground,
 * how far apart its soles stood before the shove and at the end, and its centre's speed across up
 * and height over the ground each frame. Its steps that caught it are told from the one that
 * closed its stance after (`closes`): its last, leaving as one that closes does (`closerOf`), the
 * stance it closes to holding its capture point as it comes down.
 */
export async function shoved(
  way: readonly [number, number, number],
  speed: number,
  tuning?: RagdollTuningPatch,
  asset?: typeof shod,
) {
  const { ragdoll, run } = await standingBody({ tuning, asset })
  const ground = solesHeight(ragdoll)
  const feet = stepsOf(ragdoll, ground)
  const soles = solesOf(ragdoll)
  const closer = closerOf(ragdoll, ground, tuning),
    { motion } = closer
  const touch = tuned('body.touchGap') * HUMANOID.leg
  const from = run.frame
  const stood = apartOf(ragdoll)
  const leans: number[] = [],
    speeds: number[] = [],
    heights: number[] = []
  let stumbled = from,
    aloft = 0
  shove(ragdoll, way, speed * HUMANOID.leg * massOf(ragdoll))
  run.run(frames(WATCH), (frame) => {
    feet.read(frame)
    closer.read()
    speeds.push(motion.across())
    heights.push(motion.centre.y - ground)
    if (run.has(S.stumbling)) stumbled = frame
    leans.push(angleOf(trunkOf(ragdoll), UP))
    const up = soles.every((k) => lowestOf(ragdoll, k) - ground > touch)
    if (up && !run.rose.has(S.lost)) aloft++
  })
  const landed = feet.steps.filter((step) => step.down !== undefined)
  const last = Math.max(from, maxOf(landed.map((step) => step.down!)))
  const lost = run.rose.get(S.lost)
  // Its last step closed its stance: it left with its capture point held by its soles and trunk.
  const final = landed.at(-1)
  const left = final ? final.up - from - 1 : -1
  const closes = left >= 0 && closer.offAt(left) <= closer.holds
  const catches = landed.length - (closes ? 1 : 0)
  const told = `${catches} steps catching it${closes ? ', one closing its stance' : ''}, the last down ${at(last - from)} after the shove, stumbling till ${at(stumbled - from)}, lost ${lost === undefined ? 'never' : at(lost - from)}`
  return {
    ragdoll,
    steps: landed,
    catches,
    closes,
    lifted: feet.steps.filter((step) => lost === undefined || step.up < lost).length,
    from,
    last,
    stumbled,
    stumbledEver: run.rose.has(S.stumbling),
    lost: lost !== undefined,
    lostAt: lost === undefined ? Infinity : lost - from,
    leans,
    speeds,
    heights,
    aloft,
    stood,
    apart: apartOf(ragdoll),
    told,
  }
}
