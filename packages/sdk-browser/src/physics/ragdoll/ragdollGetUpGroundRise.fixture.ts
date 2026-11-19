import { HALF_PI } from '../../../../math/src/constants.ts'
import { axisAngleQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block } from './ragdollBehaviour.fixture.ts'
import { felled } from './ragdollGetUp.fixture.ts'
import { holdClip } from './ragdollReflexes.fixture.ts'

/** A training mat's raised top, m: 4 cm thick, 3 m wide, its near edge 0.4 m before the soles of
 *  the body standing at the origin — under its shins once it lies felled forward —, the floor
 *  beside it: a step part of the body lies on and part beside. */
export const MAT = { size: [3, 0.04, 2.6], at: [0, 0.02, -1.7] } as const

/** The get-up clip's length, s, and its hips' height over its own floor at its first and last
 *  frame, m. */
const SECONDS = 1
const HIPS = [0.5, 0.44] as const

/** A turn of `angle` radians about the unit `axis`, as a clip's track holds it. */
const about = (axis: readonly number[], angle: number) =>
  Array.from(axisAngleQuaternion(new Float64Array(4), axis, angle))

/** The get-up clip, either side: on all fours, face down — its trunk level, its thighs upright
 *  under its hips, its shins laid back along its floor, its arms straight down under its shoulders
 *  —, its hips let down over `SECONDS` from `HIPS[0]` to `HIPS[1]` over that floor: its hands
 *  pressed from 3 cm to 9 cm under it, its shins laid from on it to 6 cm under it, lower than the
 *  body lay at rest. A clip made on a floor of its own asks as much of any ground it plays on. */
function onAllFours(): Clip {
  const times = new Float32Array([0, SECONDS])
  const held = (bone: string, turn: readonly number[]) => holdClip(bone, turn, SECONDS).tracks[0]
  // Turned down about its right, its spine points ahead and its front at the floor; turned back,
  // a thigh hangs upright again under it.
  const [right, up] = [
    [1, 0, 0],
    [0, 1, 0],
  ]
  const [down, back] = [about(right, -HALF_PI), about(right, HALF_PI)]
  const hips = new Float32Array([0, HIPS[0], 0, 0, HIPS[1], 0])
  return {
    name: 'onAllFours',
    duration: SECONDS,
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
 *  writhe off and its get-up at 1 by `onAllFours`, run a frame at a time until it rises: its world,
 *  its ragdoll, model and asset, what it told and its clips' advance. Risen, it is `'animated'`, at
 *  the frame it rises in — which draws it as it lay, its rise written there, its first pose set by
 *  the step after. */
export async function felledOn(onMat: boolean) {
  const world = await ragdollWorld()
  if (onMat) block(world, MAT.size, MAT.at)
  const fell = felled(world, () => {
    const clip = onAllFours()
    return { faceUp: clip, faceDown: clip }
  })
  for (let f = 0; f < 900 && fell.ragdoll.mode === 'active'; f++) world.run(1, fell.clips)
  return fell
}
