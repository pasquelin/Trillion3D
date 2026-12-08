/**
 * A ragdoll's behaviours driven at the module's own level (`ragdollReflexes.h`, laws 7 to 11): the
 * humanoid of `ragdoll.fixture.ts` made through the page, its targets, shots and tuning written as
 * raw commands (`ragdollCommands.ts`) into the frame's words, its status read from the module's
 * state words (`RAGDOLL_STATE_WORDS`). Lengths in metres, a frame one fixed step.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import {
  DEFAULT_PENETRATION_SLOP,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
} from '../../../../sdk-core/src/physics/options.ts'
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
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { capsulePart } from './ragdollModel.fixture.ts'
import { personJoints } from './ragdollPerson.fixture.ts'
import { commandsOf, type Written } from './ragdollWords.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

export type World = Awaited<ReturnType<typeof ragdollWorld>>
/** Seconds of a frame. */
export const STEP = PHYSICS_STEP
/** The humanoid's own measures (`ragdollHumanoid.fixture.ts` BONES): soles 0.05 m under its calves'
 *  capsules' ends, 1.8 m under its head's top; a leg of two 0.45 m bones from the hip; an arm of
 *  0.28 m and 0.25 m from the shoulder. */
export const HUMANOID: RagdollMeasures = { height: 1.8, leg: 0.9, arm: 0.53 }
/** The humanoid's own ways in the world (`RagdollWay`, up and down): its front up across its right
 *  (`+x`). */
export const WAYS = {
  front: [0, 0, -1],
  back: [0, 0, 1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
} as const
/** The humanoid's front. */
export const FRONT = WAYS.front
export const UP = new Vector3(0, 1, 0)
/** The test world's gravity, m/s²: the engine's (`GRAVITY_PRESETS.earth`), which `ragdollWorld`
 *  and `stageWorld` give. */
export const G = GRAVITY_PRESETS.earth

/** `asset` with a person's joint ranges. */
export { personJoints }

/** `asset` with a hand on each forearm, on the humanoid's `handL` and `handR` bones (ranks 6 and
 *  9): `length` long (0.18 m by default), 0.4 kg, its wrist a person's (±0.8 rad cones). */
export function withHands(asset: RagdollAsset, length = 0.18): RagdollAsset {
  const hands = ([-1, 1] as const).map((side) => {
    const parent = asset.parts.findIndex((p) => p.role === 'lowerArm' && p.side === side)
    return capsulePart(
      [side < 0 ? 6 : 9, parent],
      ['hand', side],
      [side < 0 ? 'left' : 'right', length, 0.035, 0.4],
      { normalHalfCone: 0.8, planeHalfCone: 0.8, twistMin: -0.4, twistMax: 0.4 },
    )
  })
  return { parts: [...asset.parts, ...hands] }
}

/** The humanoid's asset with a person's joints and hands. */
export const withPerson = (asset: RagdollAsset) => withHands(personJoints(asset))

/**
 * The humanoid — or a placement of the model `of` — placed in `world` with its soles `at` (`asset`
 * turning its own first), made in the module by frames whose RAGDOLL command `patch` may rewrite
 * before the step takes it; its id there read from that command, then tuned for its body (`tune`,
 * for `measures`, by default its own).
 */
export function made(
  world: World,
  at: readonly number[] = [0, 0, 0],
  {
    asset,
    patch,
    measures,
    of,
  }: {
    asset?: (a: RagdollAsset) => RagdollAsset
    patch?: (c: Written) => void
    measures?: RagdollMeasures
    of?: LoadedModel
  } = {},
) {
  const { ragdoll, model } = world.place(at[0], at[2], of)
  model.position.y = at[1]
  if (asset) ragdoll.setAsset(asset(ragdoll.asset))
  let id = -1
  while (id < 0) {
    world.frame()
    const all = world.writer.take()
    const command = commandsOf(all).find((c) => c.op === OP.ragdoll)
    if (command) patch?.(command)
    id = command ? command.words[1] : -1
    world.jolt.step(all, STEP)
    world.receive()
  }
  world.frame(0)
  // Tuned for the body it is — its own measures, a hand's length in its arm (`withHands`) —, as
  // the page tunes a ragdoll it makes: tuned for the bare humanoid's 0.53 m arm, a body with hands
  // (0.71 m) reached no farther than 0.53 m, and a bar 0.58 m from its shoulder was out of reach.
  tune(world, id, {}, measures ?? ragdoll.measures)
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

/** A box of `size` (full extents) centred at `at` in `world`'s scene: static, or dynamic of `mass`
 *  kg. */
export function block(world: World, size: readonly number[], at: readonly number[], mass = 0) {
  const mesh = new Mesh(box(size[0], size[1], size[2]), new Material('meshStandard'))
  mesh.position.set(at[0], at[1], at[2])
  mesh.physics = mass > 0 ? { type: 'dynamic', mass } : 'static'
  world.scene.add(mesh)
  return mesh
}

/** `make` run once a process for each list of plain arguments (`JSON.stringify`'s), its promise
 *  shared by every caller: what it makes is read once made, never changed. */
export function once<A extends readonly unknown[], R>(make: (...args: A) => Promise<R>) {
  const kept = new Map<string, Promise<R>>()
  return (...args: A) => {
    const key = JSON.stringify(args)
    let run = kept.get(key)
    if (!run) kept.set(key, (run = make(...args)))
    return run
  }
}

/** Runs `world` until `done`, `most` seconds at most; whether it came. */
export function until(world: World, done: () => boolean, most: number) {
  for (let f = 0; f < most / STEP && !done(); f++) world.run(1)
  return done()
}
/** `until`, a turn of the event loop after each frame: for what a promise settles. */
export async function waitUntil(world: World, done: () => boolean, most: number) {
  for (let f = 0; f < most / STEP && !done(); f++) {
    world.run(1)
    await new Promise((resolve) => setImmediate(resolve))
  }
  return done()
}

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
/** `ragdoll`'s measures, and the point under its pelvis at its soles — `measures.stand` under it
 *  —, where its row's points are counted from (`ragdollPerform.ts` pointOf). */
export function under(ragdoll: Ragdoll) {
  const { measures } = ragdoll
  const hip = ragdoll.parts[0].position
  return { measures, at: new Vector3(hip.x, hip.y - measures.stand, hip.z) }
}
/** A bar a test lays, m: 1.2 long across the body, 3 cm square. */
export const BAR = [1.2, 0.03, 0.03] as const
/** Part `k`'s capsule's line now, a unit vector. */
export const lineOf = (ragdoll: Ragdoll, k: number) =>
  new Vector3(0, 1, 0)
    .applyQuaternion(new Quaternion(...ragdoll.asset.parts[k].rotation))
    .applyQuaternion(ragdoll.parts[k].quaternion)
/** Part `k`'s capsule's lowest height now. */
export function lowestOf(ragdoll: Ragdoll, k: number) {
  const part = ragdoll.asset.parts[k]
  return centreOf(ragdoll, k).y - Math.abs(lineOf(ragdoll, k).y) * part.halfHeight - part.radius
}

/** The ground under `ragdoll` now: the lowest of its parts' lowest points (`lowestOf`). */
export const lowestPoint = (ragdoll: Ragdoll) =>
  minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))

/** Jolt's contacts as the module makes its world (`PhysicsSettings`): how far ahead of a body they
 *  are found, m (`mSpeculativeContactDistance`), and the share of a part's radius a step must carry
 *  it past to be cast along its motion (`mLinearCastThreshold`) — every ragdoll part's motion is cast
 *  (`EMotionQuality::LinearCast`). */
export const CONTACTS = { ahead: 0.02, castFrom: 0.75 } as const

/** How deep part `k` of `ragdoll` may go into a floor in the step it lands on it, m: as far as a
 *  step carries it past the contacts found ahead of it uncast — under `castFrom` of its radius —,
 *  else the penetration `slop` it sinks to at rest, which a cast lets it no deeper than: a cast
 *  lets it into what it meets `min(slop, ¼ radius)` (`PhysicsSystem.cpp`, its
 *  `mLinearCastMaxPenetration` capped by the slop). */
export function landingSink(ragdoll: Ragdoll, k: number, slop = DEFAULT_PENETRATION_SLOP) {
  const { radius } = ragdoll.asset.parts[k]
  const { ahead, castFrom } = CONTACTS
  return Math.max(slop, castFrom * radius - ahead)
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
