/**
 * A test humanoid standing on its balance as the behaviour tests take it (`standingBody`), and a
 * shot one (`ragdollReflexes.h` law 11, `ragdollShot.cpp`) as the shot tests take it: standing,
 * or falling far above any ground; struck by RAGDOLL_SHOT on a part at a point of that part's
 * frame, then read frame by frame. Lengths in metres, its front -z, its right +x.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_SHOT_ARMS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { writeRagdollShot } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { RAGDOLL_SHOT } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type {
  RagdollMeasures,
  RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, personJoints, pointOf, tune, type World } from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { AHEAD, armsForward, DOWN, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { FOOTED, withFeet } from './ragdollFeet.fixture.ts'
import { FNV_SEED, foldPoses } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'

/** Every shot reaction off. */
export const NO_REACTIONS = { snap: 0, spin: 0, guts: 0, knees: 0, look: 0 }

/** RAGDOLL_SHOT on part `part` of ragdoll `id`: `impulse` (N·s) at `point`, `reactions` over none,
 *  the arms' `arms`. */
export function shoot(
  world: World,
  id: number,
  part: number,
  hit: { point: XYZLike; impulse: readonly number[] },
  reactions: Partial<typeof NO_REACTIONS>,
  arms: keyof typeof RAGDOLL_SHOT_ARMS = 'none',
) {
  const r = { ...NO_REACTIONS, ...reactions }
  const point = [hit.point.x, hit.point.y, hit.point.z]
  const strengths = [r.snap, r.spin, r.guts, r.knees, r.look]
  writeRagdollShot(
    world.writer,
    id,
    part,
    { point, impulse: hit.impulse },
    strengths,
    RAGDOLL_SHOT_ARMS[arms],
  )
}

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

/** Points the shot tests strike, in their part's bone frame: the chest's front and its right front,
 *  the spine's front, the right upper arm's front. */
export const CHEST_FRONT = [0, 0.15, -0.13]
export const CHEST_RIGHT = [0.08, 0.15, -0.1]
export const SPINE_FRONT = [0, 0.1, -0.11]
export const ARM_FRONT = [0.14, 0, -0.05]
/** A bullet from in front — travelling back along `z` —, and one from behind. */
export const FROM_FRONT = [0, 0, BULLET]
export const FROM_BEHIND = [0, 0, -BULLET]
/** The fall's reflexes that pose the arms, off. */
export const ARMS_OFF = { brace: 0, protectHead: 0, windmill: 0 }

/** `asset` with `joints`' ranges (a person's by default), every part 5 kg: masses the module keeps
 *  as they are, the page's centre of mass its own (`massCentre`). */
export const even = (asset: RagdollAsset, joints = personJoints): RagdollAsset => ({
  parts: joints(asset).parts.map((part) => ({ ...part, mass: 5 })),
})

/** `asset` on feet (`withFeet`) with a person's joints. */
export const shod = (asset: RagdollAsset) => withFeet(personJoints(asset))
/** A test humanoid on feet: `shod`, its measures `FOOTED` (`standingBody`'s options). */
export const ON_FEET = { asset: shod, measures: FOOTED }
/** `ragdoll`'s calves' ranks, left then right: their tips are its ankles, their joints its knees. */
export const calvesOf = (ragdoll: Ragdoll) =>
  ([-1, 1] as const).map((side) => rankOf(ragdoll, 'calf', side))

/** How a test humanoid is stood up (`standingBody`). */
interface Standing {
  /** Where its soles are made, m. */
  at?: readonly number[]
  /** What is built in its world before it is made. */
  scene?: (world: World) => void
  /** Its asset from the humanoid's: a person's joints by default. */
  asset?: (a: RagdollAsset) => RagdollAsset
  measures?: RagdollMeasures
  /** Its tuning over the defaults, written once it is made. */
  tuning?: RagdollTuningPatch
  /** Its reflexes over every one at its default but its get-up, 0. */
  reflexes?: Partial<RagdollReflexes>
  /** Let fall `ALOFT` high, its fall's reflexes at their defaults, in place of standing. */
  aloft?: boolean
  /** Its animation's clip from its model, written each frame given the reader's frame (none: the
   *  still T pose). */
  animate?: (model: LoadedModel) => (frame: number) => void
  /** The bodies its reader follows. */
  meshes?: Mesh[]
  /** Frames it stands before it is read. */
  settle?: number
}

/**
 * The humanoid made in a new test world at `at` — its `scene` built first —, of `asset`, tuned by
 * `tuning`, every reflex but its get-up at its default and `reflexes` over them, active — or let
 * fall `ALOFT` high —, its arms animated by `animate`, run `settle` frames: its world, ragdoll,
 * model, id, reader (following `meshes`) and animation.
 */
export async function standingBody(options: Standing = {}) {
  const { at = [0, 0, 0], asset = personJoints, measures, tuning, aloft = false } = options
  const world = await ragdollWorld()
  options.scene?.(world)
  const { ragdoll, model, id } = made(world, aloft ? [at[0], ALOFT, at[2]] : at, {
    asset,
    measures,
  })
  if (tuning) tune(world, id, tuning, measures)
  ragdoll.reflexes = { getUp: 0, ...options.reflexes }
  if (aloft) ragdoll.fall()
  else ragdoll.mode = 'active'
  const animate = options.animate?.(model)
  const run = reader(world, id, options.meshes)
  run.run(options.settle ?? SETTLE, undefined, animate)
  return { world, ragdoll, model, id, run, animate }
}
export type StandingBody = Awaited<ReturnType<typeof standingBody>>

/**
 * `standingBody` as the shot tests take it: settled `SHOT_SETTLE` frames — its arms held forward
 * when `forward`, `FORWARD_SETTLE` —, its asset a person's joints (`asset` in their place when
 * given).
 */
export const shotBody = (
  options: Pick<Standing, 'aloft' | 'asset' | 'reflexes'> & { forward?: boolean } = {},
) =>
  standingBody({
    ...options,
    animate: options.forward ? (model) => armsForward(model, DOWN, AHEAD) : undefined,
    settle: options.forward ? FORWARD_SETTLE : SHOT_SETTLE,
  })

/** Shoots part `k` of `body` at its point `local` (its bone's frame) by `impulse`, N·s, with
 *  `reactions` over none and the arms' `arms`; the point struck, in the world. */
export function fire(
  body: StandingBody,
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
export function after(body: StandingBody, frames: number, each?: (frame: number) => void) {
  let frame = 0
  body.run.run(frames, () => each?.(++frame), body.animate)
}

/** The digest of `body`'s pose after `frames` frames, folded every frame. */
export function digestOver(body: StandingBody, frames: number) {
  let hash = FNV_SEED
  after(body, frames, () => (hash = foldPoses([body.ragdoll], hash)))
  return hash
}
