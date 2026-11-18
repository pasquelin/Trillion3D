import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { currentKeys } from '../../../sdk-core/src/contracts/renamedNames.ts'
import {
  channelMaskWords,
  channelWords,
  resolveCollision,
  type CollisionChannel,
  type CollisionOptions,
} from '../../../sdk-core/src/physics/collisionChannels.ts'
import {
  CAST,
  CAST_AT,
  CAST_STOP,
  CAST_WORDS,
  HIT_AT,
} from '../../../sdk-core/src/physics/layout.ts'
import type { Intersection } from '../api/query/types.ts'
import type { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { RagdollPartControl } from './ragdoll/ragdollTypes.ts'
import type { PhysicsSession } from './session/session.ts'
import { NO_INDEX } from '../../../math/src/constants.ts'

/** A shape to test at a place (`world.physics.overlap`) or to sweep along a ray (`world.raycast(at, { shape })`,
 *  where what it first touches is the hit): a sphere, a box or a capsule (upright, turned by `rotation`). */
export type OverlapShape =
  | { type: 'sphere'; radius: number }
  | { type: 'box'; halfExtents: { x: number; y: number; z: number } }
  | { type: 'capsule'; halfHeight: number; radius: number }

/** `world.raycast` asked of the physics: exact on compiled models — the triangles their cooked
 *  tiles hold —, on every body, and able to sweep a shape. */
export interface PhysicsRaycastOptions {
  /** Answer from the physics. Implied by `shape`. */
  exact?: true
  /** A shape swept along the ray instead of a ray. */
  shape?: OverlapShape
  /** How far the ray reaches, world units; left out, the camera's `far`. */
  maxDistance?: number
  /** A body the ray or shape passes through: the asker's own, looking round itself — the camera
   *  of the `character` controls names the character's capsule, as a hit on it does. */
  ignore?: Object3D
  /** The channel the trace is on and the answers it gives to channels, as a body has them
   *  (`PhysicsBodyOptions.collision`): the trace stops at what stops its channel and passes
   *  through what it senses or ignores. Left out, the sight channel, every channel stopped. */
  collision?: Pick<CollisionOptions, 'channel' | 'responses'>
  /** Stop at the bodies on these channels, whatever they answer: every one met stops it. Takes
   *  the place of `collision`; a list that names none is no list. */
  channels?: readonly (CollisionChannel | number)[]
}

/** A physics hit: the object — the compiled model, the mesh of a body, or the root of a ragdoll —,
 *  the glTF material of the cooked triangle hit (its collider's, `physics.json`), `-1` for a body's
 *  own shape, and, for a ragdoll's body, the part hit: what `ragdoll.hit` and `ragdoll.shot` take. */
export type PhysicsIntersection = Intersection & { material: number; part?: RagdollPartControl }

/** Whether `world.raycast` options ask the physics. */
export const asksPhysics = (options: unknown): options is PhysicsRaycastOptions =>
  !!options && typeof options === 'object' && ('exact' in options || 'shape' in options)

/** The word of the body a query passes through: its engine id, `NO_INDEX` for none (no `ignore`, or
 *  a body not simulated). */
export function ignoredWord(session: Pick<PhysicsSession, 'engineIdOf'>, ignore?: Object3D) {
  const id = ignore ? session.engineIdOf(ignore) : NO_INDEX
  return id < 0 ? NO_INDEX : id
}

/** Writes into `floats`, from the word `at`, the sizes of `shape`: a sphere's radius, a box's half
 *  extents, a capsule's half height then radius (`CAST_AT.extents`, `OVERLAP_AT.extents`). */
export function writeShapeExtents(floats: Float32Array, at: number, shape: OverlapShape) {
  if (shape.type === 'sphere') floats[at] = shape.radius
  else if (shape.type === 'box')
    floats.set([shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z], at)
  else floats.set([shape.halfHeight, shape.radius], at)
}

/** Writes into the cast query `words` (`CAST_AT` its fields) a ray of `reach` metres from `origin`
 *  along `direction`, or the `shape` swept along it, through the body `ignored`; what stops it
 *  (`CAST_AT.stop`, its channel or the channels it seeks) is left to the caller. `floats` views the
 *  words as numbers: a query written each frame holds its own (`castFloats`), none made per cast. */
export function writeCast(
  words: Uint32Array,
  origin: ArrayLike<number>,
  direction: ArrayLike<number>,
  reach: number,
  ignored: number,
  shape?: OverlapShape,
  floats = castFloats(words),
) {
  words[CAST_AT.kind] = shape ? CAST[shape.type] : CAST.ray
  for (let axis = 0; axis < 3; axis++) {
    floats[CAST_AT.origin + axis] = origin[axis]
    floats[CAST_AT.travel + axis] = direction[axis] * reach
  }
  if (shape) writeShapeExtents(floats, CAST_AT.extents, shape)
  words[CAST_AT.ignored] = ignored
}

/** The words of a cast query `words` as the float32s its numbers are written as. */
export const castFloats = (words: Uint32Array) =>
  new Float32Array(words.buffer, words.byteOffset, words.length)

const hitWord = new Uint32Array(1)
const hitAsFloat = new Float32Array(hitWord.buffer)

/** The float32 at word `at` (`HIT_AT`) of the hit `hit`, a scene query's answer: the one decoder
 *  of a hit's numbers. */
export function hitFloat(hit: Uint32Array, at: number) {
  hitWord[0] = hit[at]
  return hitAsFloat[0]
}

/** The three float32 at `at` (`HIT_AT.point`, `HIT_AT.normal`) of the hit `hit`, as a vector. */
const hitVector = (hit: Uint32Array, at: number) =>
  new Vector3(hitFloat(hit, at), hitFloat(hit, at + 1), hitFloat(hit, at + 2))

/**
 * One query against the simulation, between two steps (`jolt_cast`): the nearest hit along the
 * ray, or the first that stops the swept `shape`, or `null`. It reads the bodies where the last
 * step left them and holds back no step, whatever the rate it is asked at: an arm camera's sweep
 * each frame. The physics must be on: the tiles it tests are the ones it streams. A field named as
 * it was before it was renamed is read under its new name (`RENAMED.queryField`).
 */
export async function physicsRaycast(
  session: PhysicsSession | null,
  ray: Ray,
  given: PhysicsRaycastOptions,
  far: number,
): Promise<PhysicsIntersection | null> {
  if (!session)
    throw new EngineError('PHYSICS_OFF', 'An exact raycast asks the physics: turn it on first.')
  const options = currentKeys(given, 'queryField')
  const reach = options.maxDistance ?? far
  const words = new Uint32Array(CAST_WORDS)
  const ignored = ignoredWord(session, options.ignore)
  const { origin, direction } = ray
  writeCast(words, origin.elements, direction.elements, reach, ignored, options.shape)
  // The channels sought stop it where they name any, else its own channel.
  const sought = options.channels && channelMaskWords(options.channels)
  if (sought && sought[0] | sought[1]) {
    words.set(sought, CAST_AT.objectTypes)
    words[CAST_AT.stop] = CAST_STOP.objectTypes
  } else writeCastChannel(words, options.collision)
  const hit = await session.cast(words)
  const body = hit[HIT_AT.body]
  const object: Object3D | null = body === NO_INDEX ? null : session.objectOf(body)
  if (!object) return null
  const part = session.partOf(body)
  return {
    object,
    point: hitVector(hit, HIT_AT.point),
    normal: hitVector(hit, HIT_AT.normal),
    distance: hitFloat(hit, HIT_AT.fraction) * reach,
    face: -1,
    material: session.materialOf(body),
    ...(part && { part }),
  }
}

/** The words of the channel a trace runs on when it names none: the sight channel, every channel
 *  stopped. */
const DEFAULT_CAST_CHANNEL = channelWords(resolveCollision({ channel: 'sight' }, 'solid'))

/** Writes into a cast query (`CAST_WORDS`) the channel it traces on and its answers to channels,
 *  from `CAST_AT.channel`: the sight channel, every channel stopped, unless `collision` says
 *  otherwise, its fields named as before read under their new names (`RENAMED.collisionField`). */
export function writeCastChannel(
  words: Uint32Array,
  collision?: Pick<CollisionOptions, 'channel' | 'responses'>,
) {
  const given = collision && currentKeys(collision, 'collisionField')
  const asked = given
    ? channelWords(resolveCollision({ ...given, channel: given.channel ?? 'sight' }, 'solid'))
    : DEFAULT_CAST_CHANNEL
  words.set(asked, CAST_AT.channel)
}
