/**
 * A ragdoll's behaviours driven at the module's own level (`ragdollReflexes.h`, laws 7 to 11): the
 * humanoid of `ragdoll.fixture.ts` made through the page, its targets, shots and tuning written as
 * raw commands (`ragdollCommands.ts`) into the frame's words, its status read from the module's
 * state words (`RAGDOLL_STATE_WORDS`). Lengths in metres, a frame one fixed step.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  writeRagdollShot,
  writeRagdollTarget,
  writeRagdollTune,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_SHOT_ARMS,
  RAGDOLL_STATE_WORDS,
  RAGDOLL_STATUS,
  RAGDOLL_TARGET,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  defaultTuning,
  patchTuning,
  scaledTuning,
  type RagdollMeasures,
  type RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { engineIdOf } from '../simulatedIds.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { taken, type Written } from './ragdollWords.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

export type World = Awaited<ReturnType<typeof ragdollWorld>>
/** Seconds of a frame. */
export const STEP = PHYSICS_STEP
/** The humanoid's own measures (`ragdoll.fixture.ts` BONES): soles 0.05 m under its calves'
 *  capsules' ends, 1.8 m under its head's top; a leg of two 0.45 m bones from the hip; an arm of
 *  0.28 m and 0.25 m from the shoulder. */
export const HUMANOID: RagdollMeasures = { height: 1.8, leg: 0.9, arm: 0.53 }
/** The humanoid's front: up across its right (`+x`). */
export const FRONT = [0, 0, -1] as const
export const UP = new Vector3(0, 1, 0)

/** `asset` with a person's joint ranges. */
export { personJoints } from './ragdollPerson.fixture.ts'

/** `asset` with a hand on each forearm, on the humanoid's `handL` and `handR` bones (ranks 6 and
 *  9): 0.18 m long, 0.4 kg, its wrist a person's (±0.8 rad cones). */
export function withHands(asset: RagdollAsset): RagdollAsset {
  const hands = ([-1, 1] as const).map((side) => {
    const parent = asset.parts.findIndex((p) => p.role === 'lowerArm' && p.side === side)
    const s = Math.SQRT1_2
    return {
      ...asset.parts[parent],
      bone: side < 0 ? 6 : 9,
      parent,
      role: 'hand' as const,
      center: [side * 0.09, 0, 0] as [number, number, number],
      rotation: [0, 0, -side * s, s] as [number, number, number, number],
      radius: 0.035,
      halfHeight: 0.055,
      mass: 0.4,
      joint: {
        position: [0, 0, 0] as [number, number, number],
        twistAxis: [side, 0, 0] as [number, number, number],
        planeAxis: [0, 1, 0] as [number, number, number],
        normalHalfCone: 0.8,
        planeHalfCone: 0.8,
        twistMin: -0.4,
        twistMax: 0.4,
      },
    }
  })
  return { parts: [...asset.parts, ...hands] }
}

/**
 * The humanoid placed in `world` with its soles `at` (`asset` turning its own first), made in the
 * module by frames whose RAGDOLL command `patch` may rewrite before the step takes it; its id there
 * read from that command, then tuned for its body (`tune`, for `measures`).
 */
export function made(
  world: World,
  at: readonly number[] = [0, 0, 0],
  {
    asset,
    patch,
    measures,
  }: {
    asset?: (a: RagdollAsset) => RagdollAsset
    patch?: (c: Written) => void
    measures?: RagdollMeasures
  } = {},
) {
  const { ragdoll, model } = world.place(at[0], at[2])
  model.position.y = at[1]
  if (asset) ragdoll.setAsset(asset(ragdoll.asset))
  let id = -1
  while (id < 0) {
    world.frame()
    const all = world.writer.take()
    const words = { take: () => all } as unknown as CommandWriter
    const command = taken(words).find((c) => c.op === OP.ragdoll)
    if (command) patch?.(command)
    id = command ? command.words[1] : -1
    world.jolt.step(all, STEP)
    world.receive()
  }
  world.frame(0)
  tune(world, id, {}, measures)
  return { ragdoll, model, id }
}

/** RAGDOLL_TUNE for ragdoll `id`: the defaults, `patch` over them, scaled for `body`. */
export function tune(world: World, id: number, patch: RagdollTuningPatch = {}, body = HUMANOID) {
  const values = defaultTuning()
  patchTuning(values, patch)
  writeRagdollTune(world.writer, id, scaledTuning(values, body))
}

/** RAGDOLL_TARGET `kind` for ragdoll `id`'s `hands` (`RAGDOLL_HAND` bits) at `at`; a grab's body
 *  (`NO_INDEX`: the world), strength and pull. */
export function target(
  world: World,
  id: number,
  kind: keyof typeof RAGDOLL_TARGET,
  hands: number,
  at: ArrayLike<number>,
  grip: { body?: number; strength?: number; pull?: number } = {},
) {
  const { body = NO_INDEX, strength = 0, pull = 0 } = grip
  writeRagdollTarget(
    world.writer,
    id,
    { kind: RAGDOLL_TARGET[kind], hands, body },
    at,
    strength,
    pull,
  )
}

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

/** `id`'s status in the module's last state words; `null` when the step wrote none of it. */
export function statusOf(world: World, id: number) {
  const words = world.jolt.ragdolls()
  for (let at = 0; at < words.length; at += RAGDOLL_STATE_WORDS + words[at + 1] * PART_POSE_WORDS)
    if (words[at] === id) return words[at + 2]
  return null
}

/** The status `now` read at `frame` after `status`: each bit that rose or fell, the first time it
 *  does, noted at that frame in `rose` or `fell`. */
export function noteStatus(
  now: number,
  status: number,
  frame: number,
  rose: Map<number, number>,
  fell: Map<number, number>,
) {
  for (let bit = 1; bit <= RAGDOLL_STATUS.kneeling; bit <<= 1) {
    if (now & bit && !(status & bit) && !rose.has(bit)) rose.set(bit, frame)
    if (!(now & bit) && status & bit && !fell.has(bit)) fell.set(bit, frame)
  }
}

/** Runs `world` a frame at a time, `each(frame)` after each, keeping ragdoll `id`'s status: its
 *  bits now, and the frame each first rose and first fell (counted from this watch's start). */
export function watch(world: World, id: number) {
  const rose = new Map<number, number>(),
    fell = new Map<number, number>()
  let status = 0,
    frame = 0
  return {
    rose,
    fell,
    get frame() {
      return frame
    },
    has: (bit: number) => (status & bit) !== 0,
    run(frames: number, each?: (frame: number) => void) {
      for (let f = 0; f < frames; f++) {
        world.run(1)
        frame++
        const now = statusOf(world, id) ?? status
        noteStatus(now, status, frame, rose, fell)
        status = now
        each?.(frame)
      }
    },
  }
}

/** A box of `size` (full extents) centred at `at` in `world`'s scene: static, or dynamic of `mass`
 *  kg. */
export function block(world: World, size: readonly number[], at: readonly number[], mass = 0) {
  const mesh = new Mesh(box(size[0], size[1], size[2]), new Material('meshStandard'))
  mesh.position.set(at[0], at[1], at[2])
  mesh.physics = mass > 0 ? { type: 'dynamic', mass } : 'static'
  world.scene.add(mesh)
  return mesh
}

/** The engine id of `mesh`'s body once the page has reconciled it. */
export const bodyOf = (world: World, mesh: Mesh) => engineIdOf(world.bodies, mesh)

/** Part `k`'s point `local` (its bone's frame) where it stands now. */
export function pointOf(ragdoll: Ragdoll, k: number, local: ArrayLike<number>) {
  const { position, quaternion } = ragdoll.parts[k]
  return new Vector3(local[0], local[1], local[2]).applyQuaternion(quaternion).add(position)
}
/** Part `k`'s capsule's centre now. */
export const centreOf = (ragdoll: Ragdoll, k: number) =>
  pointOf(ragdoll, k, ragdoll.asset.parts[k].center)
/** Part `k`'s tip now: its capsule's far end and radius, the humanoid's bone's length. */
export const tipOf = (ragdoll: Ragdoll, k: number) =>
  pointOf(
    ragdoll,
    k,
    ragdoll.asset.parts[k].center.map((v) => 2 * v),
  )
/** The way `local` of part `k`'s frame points now. */
export const wayOf = (ragdoll: Ragdoll, k: number, local: readonly number[]) =>
  new Vector3(local[0], local[1], local[2]).applyQuaternion(ragdoll.parts[k].quaternion)
/** Part `k`'s capsule's lowest height now. */
export function lowestOf(ragdoll: Ragdoll, k: number) {
  const part = ragdoll.asset.parts[k]
  const axis = new Vector3(0, 1, 0)
    .applyQuaternion(new Quaternion(...part.rotation))
    .applyQuaternion(ragdoll.parts[k].quaternion)
  return centreOf(ragdoll, k).y - Math.abs(axis.y) * part.halfHeight - part.radius
}

export const dot = (a: XYZLike, b: XYZLike) => a.x * b.x + a.y * b.y + a.z * b.z
export const minus = (a: XYZLike, b: XYZLike) => new Vector3(a.x - b.x, a.y - b.y, a.z - b.z)
export const cross = (a: XYZLike, b: XYZLike) =>
  new Vector3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
/** The angle between `a` and `b`, radians. */
export const angleOf = (a: XYZLike, b: XYZLike) => Math.atan2(cross(a, b).length(), dot(a, b))
/** The signed angle about the unit `axis` from `a` to `b`, each taken across it. */
export function turnAbout(a: XYZLike, b: XYZLike, axis: XYZLike) {
  const across = (v: XYZLike) =>
    minus(v, new Vector3(axis.x, axis.y, axis.z).multiplyScalar(dot(v, axis)))
  const [p, q] = [across(a), across(b)]
  return Math.atan2(dot(cross(p, q), axis), dot(p, q))
}
