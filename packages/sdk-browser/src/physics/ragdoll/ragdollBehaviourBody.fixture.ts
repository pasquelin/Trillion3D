/**
 * What a ragdoll's behaviours are measured by, as a person's would be: where its face, its front
 * and its hands point, how far a joint turned from another run's, the way a hand circles about
 * the shoulders, and its centre's motion. Lengths in metres, angles in radians.
 */
import { ASLEEP_BIT, BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollRole } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_TUNING,
  type RagdollTuningSpec,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  centreOf,
  cross,
  FRONT,
  made,
  minus,
  personJoints,
  statusOf,
  STEP,
  turnAbout,
  UP,
  wayOf,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { FNV_SEED, foldPoses, massCentre, shove, STEPS_ONCE } from './ragdollReflexes.fixture.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A tuning value's default by its `group.name`, read from the table by name so a row renamed
 *  elsewhere leaves this one; `fallback` when the table has no such row yet. */
export function tuned(name: string, fallback?: number) {
  const [group, value] = name.split('.')
  const groups = RAGDOLL_TUNING as Record<string, Record<string, RagdollTuningSpec>>
  const spec = groups[group]?.[value]
  if (spec) return spec.default
  if (fallback === undefined) throw new Error(`no tuning row ${name}`)
  return fallback
}

/** The rank of `ragdoll`'s part of `role` on `side`, its side left out for a role the body has on
 *  its middle alone (a chest, a head). */
export function rankOf(ragdoll: Ragdoll, role: RagdollRole, side?: -1 | 0 | 1) {
  const sided = ragdoll.parts.some((part) => part.role === role && part.side !== 0)
  return ragdoll.part(role, sided ? side : undefined).index
}

/** The way its face looks now: its head's front. */
export const faceOf = (ragdoll: Ragdoll) => wayOf(ragdoll, rankOf(ragdoll, 'head'), FRONT)
/** The way its pelvis faces now. */
export const frontOf = (ragdoll: Ragdoll) => wayOf(ragdoll, 0, FRONT)
/** Its pelvis's turn about up from its rest front, signed about up. */
export const yawOf = (ragdoll: Ragdoll) =>
  turnAbout(new Vector3(FRONT[0], FRONT[1], FRONT[2]), frontOf(ragdoll), UP)

/** The way across its shoulders now: its pelvis's right. */
export const acrossOf = (ragdoll: Ragdoll) => wayOf(ragdoll, 0, [1, 0, 0])

/** The way `aside` radians to the right of its rest front (`FRONT`) and `up` radians above it. */
export const wayTo = (aside: number, up: number) =>
  new Vector3(Math.sin(aside) * Math.cos(up), Math.sin(up), -Math.cos(aside) * Math.cos(up))

/** Where the joint of part `k` with its parent stands now: its bone's origin. */
export const jointOf = (ragdoll: Ragdoll, k: number) =>
  new Vector3().copy(ragdoll.parts[k].position)

/** The rotation vector (axis times angle, the shorter way) of the unit `q`. */
export function rotationOf(q: Quaternion) {
  const sign = q.w < 0 ? -1 : 1
  const v = new Vector3(q.x * sign, q.y * sign, q.z * sign)
  const half = v.length()
  if (half < 1e-12) return new Vector3()
  return v.multiplyScalar((2 * Math.atan2(half, q.w * sign)) / half)
}

/** How far part `k`'s joint of run `a` has turned past the same joint of run `b`, in the world:
 *  the turn of `a`'s part in its parent's frame over `b`'s, as a rotation vector. */
export function twitchOf(a: Ragdoll, b: Ragdoll, k: number) {
  const parent = a.asset.parts[k].parent
  const local = (r: Ragdoll) =>
    new Quaternion().copy(r.parts[parent].quaternion).invert().multiply(r.parts[k].quaternion)
  const by = local(b).invert().multiply(local(a)).normalize()
  return rotationOf(by).applyQuaternion(a.parts[parent].quaternion)
}

/** Its trunk now: from its pelvis's capsule centre to its chest's, m. */
export const trunkOf = (ragdoll: Ragdoll) =>
  minus(centreOf(ragdoll, rankOf(ragdoll, 'chest')), centreOf(ragdoll, rankOf(ragdoll, 'pelvis')))

/** The signed angle about the shoulders' axis from the trunk (pelvis to chest) to the way from
 *  the shoulder `shoulder` to `tip`; NaN while that way lies within `least` of the axis. */
export function circleAngle(ragdoll: Ragdoll, shoulder: XYZLike, tip: XYZLike, least = 0.1) {
  const axis = acrossOf(ragdoll)
  const trunk = trunkOf(ragdoll)
  const way = minus(tip, shoulder)
  if (cross(way, axis).length() < least) return Number.NaN
  return turnAbout(trunk, way, axis)
}

/** `angle` taken the shorter way round, within [−π, π]. */
export const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/** The angle swept by a series of angles taken a frame apart, each step the shorter way; the
 *  frames with no angle (NaN) left out. */
export function swept(angles: readonly number[]) {
  let sum = 0,
    last = Number.NaN
  for (const angle of angles) {
    if (Number.isNaN(angle)) continue
    if (!Number.isNaN(last)) sum += wrap(angle - last)
    last = angle
  }
  return sum
}

/** Sets every part of `ragdoll` moving as one rigid body: `drift` m/s, and `spin` rad/s about its
 *  centre of mass (world axes). */
export function setMotion(
  world: World,
  ragdoll: Ragdoll,
  drift: readonly number[],
  spin: readonly number[],
) {
  const c = massCentre(ragdoll),
    w = new Vector3(spin[0], spin[1], spin[2])
  ragdoll.parts.forEach((part, k) => {
    const turning = cross(w, minus(centreOf(ragdoll, k), c))
    const index = part._engine & BODY_INDEX
    world.writer.velocity(index, [drift[0] + turning.x, drift[1] + turning.y, drift[2] + turning.z])
    world.writer.angularVelocity(index, spin)
  })
}

/** Seconds of `frames` frames. */
export const seconds = (frames: number) => frames * STEP
/** The frames of `time` seconds, the nearest whole count. */
export const frames = (time: number) => Math.round(time / STEP)
/** `frames` as seconds for a message. */
export const at = (frame: number | undefined) =>
  frame === undefined ? 'never' : `${(frame * STEP).toFixed(3)} s`
/** A number for a message. */
export const n = (value: number, digits = 3) => value.toFixed(digits)
/** Degrees of `radians`, for a message. */
export const deg = (radians: number) => `${((radians * 180) / Math.PI).toFixed(1)}°`
/** Radians of a degree: the engine's `DEG2RAD`. */
export { DEG2RAD as DEG } from '../../../../math/src/constants.ts'

/** A body's pose as a step reports it. */
export interface BodyPose {
  position: Vector3
  quaternion: Quaternion
}

/** Every bit a ragdoll's status has (`RAGDOLL_STATUS`), each read for its rise and its fall. */
const STATUS_BITS: readonly number[] = Object.values(RAGDOLL_STATUS)

/**
 * Runs `world` a frame at a time as `world.run(1)` does, reading after each step where `meshes`'
 * bodies stand (`poses`, the last reported kept while one sleeps; `meshes` may grow) and ragdoll
 * `id`'s status: the frame each bit first rose and first fell (`rose`, `fell`, counted from this
 * reader's start).
 */
export function reader(world: World, id: number, meshes: readonly Mesh[] = []) {
  const poses: BodyPose[] = meshes.map((mesh) => ({
    position: new Vector3().copy(mesh.position),
    quaternion: new Quaternion().copy(mesh.quaternion),
  }))
  const rose = new Map<number, number>(),
    fell = new Map<number, number>()
  let status = 0,
    frame = 0
  return {
    poses,
    rose,
    fell,
    get frame() {
      return frame
    },
    /** `frames` frames, `each(frame)` after each; `animate(frame)` writes the animation first, as
     *  a clip does. */
    run(frames: number, each?: (frame: number) => void, animate?: (frame: number) => void) {
      for (let f = 0; f < frames; f++) {
        animate?.(frame)
        world.frame()
        const count = world.step()
        const words = world.jolt.poses(count)
        const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
        for (let r = 0; r < count; r++) {
          const index = words[r * POSE_WORDS] & ~ASLEEP_BIT & BODY_INDEX
          const m = meshes.findIndex((mesh) => mesh.physics!._index === index)
          if (m < 0) continue
          // A mesh added to `meshes` after the reader was made has its pose from its first step.
          const pose = (poses[m] ??= { position: new Vector3(), quaternion: new Quaternion() })
          pose.position.fromArray(floats, r * POSE_WORDS + 1)
          pose.quaternion.fromArray(floats, r * POSE_WORDS + 4)
        }
        world.receive()
        world.frame(0)
        frame++
        const now = statusOf(world, id) ?? status
        for (const bit of STATUS_BITS) {
          if (now & bit && !(status & bit) && !rose.has(bit)) rose.set(bit, frame)
          if (!(now & bit) && status & bit && !fell.has(bit)) fell.set(bit, frame)
        }
        status = now
        each?.(frame)
      }
    },
    has: (bit: number) => (status & bit) !== 0,
    /** Frames until `done`, `most` seconds at most, `animate` as `run`'s; whether it came. */
    until(done: () => boolean, most: number, animate?: (frame: number) => void) {
      for (let f = 0; f < frames(most) && !done(); f++) this.run(1, undefined, animate)
      return done()
    },
  }
}

/** The frames run after the shove: the step and its standing still after. */
const AFTER = 90

/** The humanoid on flat ground, balance on, `setup` done to it once made, shoved into a step by
 *  `push` (0: left standing): the scene's casts (`jolt_scene_cast_visits`) and the digest of its
 *  poses over the frames after the shove, and the frames it stepped and lost its balance at. */
export async function stepCasts(
  setup: (ragdoll: Ragdoll, world: World, id: number) => void,
  push = STEPS_ONCE,
) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  setup(ragdoll, world, id)
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(30)
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const before = casts()
  if (push > 0) shove(ragdoll, FRONT, push)
  let hash = FNV_SEED
  run.run(AFTER, () => void (hash = foldPoses([ragdoll], hash)))
  return {
    casts: casts() - before,
    digest: hash.toString(16),
    stepped: run.rose.get(RAGDOLL_STATUS.stumbling),
    lost: run.rose.get(RAGDOLL_STATUS.lost),
  }
}

/** Where `local`, a point of a body standing at `pose`, stands in the world. */
export const placed = (pose: BodyPose, local: XYZLike) =>
  new Vector3(local.x, local.y, local.z).applyQuaternion(pose.quaternion).add(pose.position)

/** The right elbow's turn now: its forearm's frame in its upper arm's, its `w` kept positive. */
export function elbowTurn(ragdoll: Ragdoll) {
  const upper = ragdoll.part('upperArm', 1).index,
    lower = ragdoll.part('lowerArm', 1).index
  const q = ragdoll.parts[upper].quaternion
    .clone()
    .invert()
    .multiply(ragdoll.parts[lower].quaternion)
  return q.w < 0 ? q.set(-q.x, -q.y, -q.z, -q.w) : q
}
/** An elbow turn's swing about its plane axis, forward, radians: 0 straight, below 0 bent back. */
export const forward = (q: Quaternion) => 2 * Math.atan2(q.y, q.w)

/** The angle, rad, a unit turn moved between `a` and `b`, each its four numbers (`x, y, z, w`). */
export const turnBetween = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))

/** The arms' bones (`ragdoll.fixture.ts` BONES) by side: upper arm, forearm. */
const ARM_BONES = { [-1]: [4, 5], [1]: [7, 8] } as const
/** Upper arms forward and 30° down, forearms straight ahead: the wrists 0.36 m apart before the
 *  chest. */
export const DOWN = [0, -0.5, -0.866]
export const AHEAD = [0, 0, -1]

/** Writes the arms held forward on `model`'s bones, as a clip writes them: each upper arm along
 *  `upper`, each forearm along `lower` — the right arm's ways, the left's mirrored. */
export function armsForward(
  model: LoadedModel,
  upper: readonly number[],
  lower: readonly number[],
) {
  return () => {
    for (const side of [-1, 1] as const) {
      const rest = new Vector3(side, 0, 0)
      const way = (v: readonly number[]) => new Vector3(v[0] * side, v[1], v[2]).normalize()
      const shoulder = new Quaternion().setFromUnitVectors(rest, way(upper))
      const elbow = new Quaternion().setFromUnitVectors(rest, way(lower))
      model.bone(ARM_BONES[side][0])!.quaternion.copy(shoulder)
      model.bone(ARM_BONES[side][1])!.quaternion.copy(shoulder.clone().invert().multiply(elbow))
    }
  }
}
