import { HALF_PI } from '../../../../math/src/constants.ts'
import { axisAngleQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { GROUND, ragdollWorld } from './ragdoll.fixture.ts'
import { block } from './ragdollBehaviour.fixture.ts'
import { felled } from './ragdollGetUp.fixture.ts'
import { surfaceOf } from './ragdollGetUpGround.fixture.ts'
import { holdClip } from './ragdollReflexes.fixture.ts'

/** A training mat's raised top, m: 4 cm thick, 3 m wide, its near edge 0.4 m before the soles of
 *  the body standing at the origin — under its shins once it lies felled forward —, the floor
 *  beside it: a step part of the body lies on and part beside. */
export const MAT = { size: [3, 0.04, 2.6], at: [0, 0.02, -1.7] } as const

/** The world's floor, its top at 0, and the mat laid on it, as the module holds them. */
export const FLOOR = surfaceOf('floor', GROUND, [0, -GROUND[1] / 2, 0])
export const MAT_TOP = surfaceOf("mat's raised top", MAT.size, MAT.at)

/** How long the get-up clip moves, s, and its hips' height over its own floor at its first frame
 *  and from the end of its motion on, m. */
export const SECONDS = 1
const HIPS = [0.5, 0.44] as const

/** A turn of `angle` radians about the unit `axis`, as a clip's track holds it. */
const about = (axis: readonly number[], angle: number) =>
  Array.from(axisAngleQuaternion(new Float64Array(4), axis, angle))

/** The get-up clip, either side: on all fours, face down — its trunk level, its thighs upright
 *  under its hips, its shins laid back along its floor, its arms straight down under its shoulders
 *  —, its hips let down over `SECONDS` from `HIPS[0]` to `HIPS[1]` over that floor: its hands
 *  pressed from 3 cm to 9 cm under it, its shins laid from on it to 6 cm under it, lower than the
 *  body lay at rest. A clip made on a floor of its own asks as much of any ground it plays on. Its
 *  last pose held `hold` seconds more, still. */
function onAllFours(hold: number): Clip {
  // Its hips let down over its motion, then held where they came `hold` seconds on.
  const keys = hold > 0 ? [0, SECONDS, SECONDS + hold] : [0, SECONDS]
  const times = new Float32Array(keys)
  const hips = new Float32Array(keys.flatMap((time) => [0, time > 0 ? HIPS[1] : HIPS[0], 0]))
  const held = (bone: string, turn: readonly number[]) => holdClip(bone, turn, SECONDS).tracks[0]
  // Turned down about its right, its spine points ahead and its front at the floor; turned back,
  // a thigh hangs upright again under it.
  const [right, up] = [
    [1, 0, 0],
    [0, 1, 0],
  ]
  const [down, back] = [about(right, -HALF_PI), about(right, HALF_PI)]
  return {
    name: 'onAllFours',
    duration: SECONDS + hold,
    tracks: [
      { name: 'hips.position', kind: 'vector' as const, times, values: hips },
      held('hips', down),
      held('thighL', back),
      held('thighR', back),
      held('calfL', down),
      held('calfR', down),
      held('upperArmL', about(up, -HALF_PI)),
      held('upperArmR', about(up, HALF_PI)),
    ],
  }
}

/** The humanoid felled forward (`felled`) — onto the mat (`onMat`), or on plain flat ground —, its
 *  writhe off and its get-up at 1 by `onAllFours`, its last pose held `hold` seconds, run a frame
 *  at a time until it rises: its world, its ragdoll, model and asset, what it told, its clips'
 *  advance and the mat's mesh (null on flat ground). Risen, it is `'animated'`, at the frame it
 *  rises in — which draws it as it lay, its rise written there, its first pose set by the step
 *  after. */
export async function felledOn(onMat: boolean, hold = 0) {
  const world = await ragdollWorld()
  const mat = onMat ? block(world, MAT.size, MAT.at) : null
  const fell = felled(world, () => {
    const clip = onAllFours(hold)
    return { faceUp: clip, faceDown: clip }
  })
  for (let f = 0; f < 900 && fell.ragdoll.mode === 'active'; f++) world.run(1, fell.clips)
  return { ...fell, mat }
}
