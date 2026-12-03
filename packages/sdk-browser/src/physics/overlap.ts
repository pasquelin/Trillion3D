import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { currentKeys, renamed } from '../../../sdk-core/src/contracts/renamedNames.ts'
import {
  channelMaskWords,
  channelWords,
  resolveCollision,
  type CollisionChannel,
  type CollisionOptions,
} from '../../../sdk-core/src/physics/collisionChannels.ts'
import {
  CAST,
  OVERLAP,
  OVERLAP_HIT,
  OVERLAP_HIT_WORDS,
  OVERLAP_AT,
  OVERLAP_WORDS,
} from '../../../sdk-core/src/physics/layout.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { RagdollPartControl } from './ragdoll/ragdollTypes.ts'
import { ignoredWord, queryCollision, writeShapeExtents, type OverlapShape } from './raycast.ts'
import type { PhysicsSession } from './session/session.ts'

/** The words of the channel an overlap tests on when it names none: the channel, then the masks of what it stops and senses (`OVERLAP_AT`). */
const DEFAULT_OVERLAP_CHANNEL = channelWords(resolveCollision(undefined, 'solid'))

/** What `world.physics.overlap` asks, beyond the shape. */
export interface OverlapOptions {
  /** The shape's centre, world frame. */
  at: { x: number; y: number; z: number }
  /** A unit quaternion `[x, y, z, w]`. @defaultValue [0, 0, 0, 1] */
  rotation?: readonly [number, number, number, number]
  /**
   * The channel the query is on and the answers it gives to channels, as a body has them
   * (`CollisionOptions`): the query meets a body by the lesser of what each answers to the other's
   * channel — both `stop`, the body stops the query; either `sense`, the query senses it; either
   * `ignore`, it is not met. A body that takes part in no query is never met. Left out, the
   * scenery channel, every channel stopped.
   */
  collision?: Pick<CollisionOptions, 'channel' | 'responses'>
  /** Seek the bodies on these channels, whatever they answer: every one met stops the query. Takes
   *  the place of `collision`. */
  channels?: readonly (CollisionChannel | number)[]
  /** `multi` lists every body met; `any` stops at the first met; `stopping` at the first that
   *  stops the query. @defaultValue "multi" */
  mode?: 'multi' | 'any' | 'stopping'
  /** A body the query passes through: the asker's own. */
  ignore?: Object3D
}

/** A body a shape met: its object, whether it stops the query (else the query senses it), the glTF
 *  material of the cooked triangle met (`-1` for a body's own shape) and, for a ragdoll's body, the
 *  part met: a ragdoll gives one hit a part the shape meets, each naming its root. */
export interface OverlapHit {
  /** The object of the body met. */
  object: Object3D
  /** Whether the body stops the query; false, the query senses it. */
  stops: boolean
  /** The glTF material index of the cooked triangle met, `-1` for a body's own shape. */
  material: number
  /** The ragdoll part met, for a ragdoll's body; absent otherwise. */
  part?: RagdollPartControl
}

/** What a shape met: the bodies in the order of their engine ids, and whether one stops it. */
export interface OverlapResult {
  /** The bodies met, in the order of their engine ids. */
  hits: OverlapHit[]
  /** Whether any body met stops the query. */
  stops: boolean
}

const SHAPE = { sphere: CAST.sphere, box: CAST.box, capsule: CAST.capsule } as const

/** A mode a page names (`OverlapOptions.mode`). */
type OverlapMode = NonNullable<OverlapOptions['mode']>

/** The module's word of each mode a page names: the layout's table (`OVERLAP`) holds the module's
 *  modes of channels sought too, which a page never names, and every object's inherited words. */
const PAGE_MODES = {
  multi: OVERLAP.multi,
  any: OVERLAP.any,
  stopping: OVERLAP.stopping,
} as const satisfies Record<OverlapMode, number>

/** The mode `given` names, `multi` for none, one named as before it was renamed read under its
 *  new name (`RENAMED.overlapMode`); any other refused (`OVERLAP_MODE`), never written as a word
 *  the module reads as another mode. */
function pageMode(given: unknown): OverlapMode {
  const mode = renamed('overlapMode', given ?? 'multi')
  if (typeof mode === 'string' && Object.hasOwn(PAGE_MODES, mode)) return mode as OverlapMode
  throw new EngineError(
    'OVERLAP_MODE',
    `Overlap mode ${JSON.stringify(given)} does not exist: ${Object.keys(PAGE_MODES).join(', ')}.`,
    { mode: given },
  )
}

/**
 * What `shape` meets at a place, asked of the running physics between two steps (`jolt_overlap`):
 * the bodies it overlaps or touches, by the rules two bodies meet by. Reads the last step's
 * bodies; the physics must be on. A field or a mode named as it was before it was renamed is read
 * under its new name (`RENAMED.queryField`, `RENAMED.overlapMode`).
 * @example
 * const { hits } = await world.physics.overlap({ type: 'sphere', radius: 2 }, { at: crate.position, collision: { channel: 'avatar' } })
 */
export async function physicsOverlap(
  session: PhysicsSession | null,
  shape: OverlapShape,
  given: OverlapOptions,
): Promise<OverlapResult> {
  if (!session)
    throw new EngineError('PHYSICS_OFF', 'An overlap query asks the physics: turn it on first.')
  const options = currentKeys(given, 'queryField')
  const collision = queryCollision(options.collision)
  const words = new Uint32Array(OVERLAP_WORDS)
  const floats = new Float32Array(words.buffer)
  const bySought = !!options.channels
  const mode = pageMode(options.mode)
  words[OVERLAP_AT.mode] = bySought
    ? mode === 'multi'
      ? OVERLAP.multiSought
      : OVERLAP.anySought
    : PAGE_MODES[mode]
  words[OVERLAP_AT.shape] = SHAPE[shape.type]
  writeShapeExtents(floats, OVERLAP_AT.extents, shape)
  floats.set([options.at.x, options.at.y, options.at.z], OVERLAP_AT.position)
  floats.set(options.rotation ?? [0, 0, 0, 1], OVERLAP_AT.rotation)
  // The query answers like a body of its own: the channel and responses are a body's.
  words.set(
    collision ? channelWords(resolveCollision(collision, 'solid')) : DEFAULT_OVERLAP_CHANNEL,
    OVERLAP_AT.channel,
  )
  words.set(channelMaskWords(options.channels), OVERLAP_AT.sought)
  words[OVERLAP_AT.ignored] = ignoredWord(session, options.ignore)
  const reply = await session.overlap(words)
  const hits: OverlapHit[] = []
  for (let i = 0; i < reply.length; i += OVERLAP_HIT_WORDS) {
    const object = session.objectOf(reply[i])
    if (!object) continue
    const part = session.partOf(reply[i])
    hits.push({
      object,
      stops: (reply[i + 1] & OVERLAP_HIT.stops) !== 0,
      material: session.materialOf(reply[i]),
      ...(part && { part }),
    })
  }
  return { hits, stops: hits.some((hit) => hit.stops) }
}
