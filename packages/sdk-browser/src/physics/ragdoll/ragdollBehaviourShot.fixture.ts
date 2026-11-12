/**
 * A shot humanoid (`ragdollReflexes.h` law 11, `ragdollShot.cpp`) as the shot tests take it:
 * standing on its balance, or falling far above any ground; struck by RAGDOLL_SHOT on a part at a
 * point of that part's frame, then read frame by frame.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { RAGDOLL_SHOT_ARMS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_SHOT } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, NO_REACTIONS, personJoints, pointOf, shoot } from './ragdollBehaviour.fixture.ts'
import { AHEAD, armsForward, DOWN, reader } from './ragdollBehaviourBody.fixture.ts'
import { foldPoses } from './ragdollReflexes.fixture.ts'
import type { RagdollReflexes } from './ragdollTypes.ts'

/** Frames it stands before the shot: settled, awake; with its arms brought forward first, more. */
export const SHOT_SETTLE = 20
const FORWARD_SETTLE = 60
/** Its soles' height when shot in the air, m: 3 s of fall above the ground. */
const ALOFT = 50
/** A pistol bullet's impulse, N·s. */
export const BULLET = 8
/** Each reaction at its default (`RAGDOLL_SHOT`). */
export const DEFAULT_REACTIONS = Object.fromEntries(
  Object.entries(RAGDOLL_SHOT).map(([name, spec]) => [name, spec.default]),
) as typeof NO_REACTIONS

/**
 * The humanoid with a person's joints (`personJoints`; `asset` in their place when given) standing
 * on its balance `SHOT_SETTLE` frames — or let fall `ALOFT` high, its fall's reflexes at their
 * defaults —, its arms held forward when `forward`, every reflex but its get-up at its default,
 * `reflexes` over them; its `reader`.
 */
export async function shotBody(
  options: {
    aloft?: boolean
    forward?: boolean
    asset?: (a: RagdollAsset) => RagdollAsset
    reflexes?: Partial<RagdollReflexes>
  } = {},
) {
  const { aloft = false, forward = false, asset = personJoints, reflexes = {} } = options
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, aloft ? ALOFT : 0, 0], { asset })
  ragdoll.reflexes = { getUp: 0, ...reflexes }
  if (aloft) ragdoll.fall()
  else ragdoll.mode = 'active'
  const animate = forward ? armsForward(model, DOWN, AHEAD) : undefined
  const run = reader(world, id)
  run.run(forward ? FORWARD_SETTLE : SHOT_SETTLE, undefined, animate)
  return { world, ragdoll, id, run, animate }
}
export type ShotBody = Awaited<ReturnType<typeof shotBody>>

/** Shoots part `k` of `body` at its point `local` (its bone's frame) by `impulse`, N·s, with
 *  `reactions` over none and the arms' `arms`; the point struck, in the world. */
export function fire(
  body: ShotBody,
  k: number,
  local: readonly number[],
  impulse: readonly number[],
  reactions: Partial<typeof NO_REACTIONS>,
  arms: keyof typeof RAGDOLL_SHOT_ARMS = 'none',
) {
  const point = pointOf(body.ragdoll, k, local)
  shoot(body.world, body.id, k, { point, impulse }, reactions, arms)
  return point
}

/** Runs `body` `frames` frames, its animation written first; `each(frame)` after each, counted
 *  from this run's start. */
export function after(body: ShotBody, frames: number, each?: (frame: number) => void) {
  let frame = 0
  body.run.run(frames, () => each?.(++frame), body.animate)
}

/** The digest of `body`'s pose after `frames` frames, folded every frame. */
export function digestOver(body: ShotBody, frames: number) {
  let hash = 2166136261
  after(body, frames, () => (hash = foldPoses([body.ragdoll], hash)))
  return hash
}
