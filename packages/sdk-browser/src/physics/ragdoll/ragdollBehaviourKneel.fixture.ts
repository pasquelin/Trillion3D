/**
 * A shot humanoid dropped to its knees (`ragdollReflexes.h` law 11, `ragdollShot.cpp` kneel) as
 * the kneeling tests take it: standing, shot in the chest from in front with `knees` at 1, then
 * run until it kneels; its trunk's tilt and its knees' heights read as a person's.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_STATUS as S,
  type RAGDOLL_SHOT_ARMS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { angleOf, tipOf, tune, UP } from './ragdollBehaviour.fixture.ts'
import { frames, rankOf, trunkOf } from './ragdollBehaviourBody.fixture.ts'
import {
  after,
  CHEST_FRONT,
  fire,
  FROM_FRONT,
  SHOT_SETTLE,
  shotBody,
  type NO_REACTIONS,
} from './ragdollBehaviourShot.fixture.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'

/** The longest it is given to come down on its knees, seconds: `shot.kneesAfter` and
 *  `shot.kneelFold` at their defaults and more. */
const KNEEL_WAIT = 3

/** The angle of its trunk — its pelvis's centre to its chest's — from upright, radians. */
export const trunkTilt = (ragdoll: Ragdoll) => angleOf(trunkOf(ragdoll), UP)

/** How high its knee on `side` stands over the ground: its thigh's tip less its radius, metres. */
export function kneeHeight(ragdoll: Ragdoll, side: -1 | 1) {
  const thigh = rankOf(ragdoll, 'thigh', side)
  return tipOf(ragdoll, thigh).y - ragdoll.asset.parts[thigh].radius
}

/** Its pelvis's height, a share of its standing one, below which it is down off its knees — the
 *  kneel holds it at 0.35 to 0.65 —, and the seconds it is given to get there once limp. */
export const DOWN = 0.35
export const DOWN_BY = 2

/**
 * The humanoid of `shotBody` (`asset` over a person's joints when given), `reflexes` set and stood
 * on them `SHOT_SETTLE` frames when given, `tuning` over the defaults when given; shot in the chest
 * from in front with `knees` 1 and `reactions` over it, its arms `arms`; then run until it kneels,
 * `KNEEL_WAIT` at most, `each(ragdoll)` after each frame. The body, the
 * reader's frame at the shot, the frames from the shot to its knees' landing (undefined: never),
 * and its pelvis's standing height.
 */
export async function kneeling(
  options: {
    asset?: (a: RagdollAsset) => RagdollAsset
    reflexes?: Partial<RagdollReflexes>
    reactions?: Partial<typeof NO_REACTIONS>
    arms?: keyof typeof RAGDOLL_SHOT_ARMS
    tuning?: RagdollTuningPatch
    each?: (ragdoll: Ragdoll) => void
  } = {},
) {
  const { reflexes, reactions = {}, arms = 'none', tuning, each } = options
  const body = await shotBody({ asset: options.asset })
  if (reflexes) {
    body.ragdoll.reflexes = reflexes
    after(body, SHOT_SETTLE)
  }
  if (tuning) tune(body.world, body.id, tuning)
  const [shot, stood] = [body.run.frame, body.ragdoll.parts[0].position.y]
  const chest = rankOf(body.ragdoll, 'chest')
  fire(body, chest, CHEST_FRONT, FROM_FRONT, { knees: 1, ...reactions }, arms)
  for (let f = 0; f < frames(KNEEL_WAIT) && !body.run.rose.has(S.kneeling); f++)
    after(body, 1, () => each?.(body.ragdoll))
  const rose = body.run.rose.get(S.kneeling)
  return { body, shot, knelt: rose === undefined ? undefined : rose - shot, stood }
}
