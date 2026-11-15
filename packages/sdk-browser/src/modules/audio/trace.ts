import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { CAST_WORDS, HIT_AT, HIT_WORDS } from '../../../../sdk-core/src/physics/engine.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { hitFloat, writeCast, writeCastChannel } from '../../physics/engine.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'
import type { Engine } from '../../session/engine/types.ts'

/** What blocks a line: the node met first, and its metres from the line's start. */
export interface SoundTraceHit {
  /** The node that blocks the line: a body's mesh or compiled model, or a drawn mesh. */
  object: Object3D
  /** Metres from the line's start to where it is blocked. */
  distance: number
}

/** A point, as `{ x, y, z }`. */
export type TracePoint = {
  /** The x coordinate, in metres. */
  readonly x: number
  /** The y coordinate, in metres. */
  readonly y: number
  /** The z coordinate, in metres. */
  readonly z: number
}

/** One line asked: from, to, the node it passes through, and who hears its answer or its refusal. */
type Line = {
  from: TracePoint
  to: TracePoint
  ignore: Object3D | null
  settle: (hit: SoundTraceHit | null) => void
  refuse: (error: Error) => void
}

/** The refusal of a line whose world was let go before it was answered. */
const disposed = () =>
  new Error('listener.trace: the world was disposed before the line was answered.')

/** How many surfaces that let a line through a drawn trace passes before it gives up (blocked by
 *  the last), so a forest of leaves costs a bounded number of casts. */
const THROUGH = 4
/** Metres past a surface that lets the line through the next cast starts from. */
const PAST = 1e-3

/** Whether the drawn surface of `node` lets a line of sight through: a blended, transmissive or
 *  cut-out material — a pane of glass, foliage —, which sound crosses, muffled by nothing more. */
function letsThrough(node: Object3D) {
  const worn = (node as Mesh).isMesh ? (node as Mesh).material : undefined
  const material = (Array.isArray(worn) ? worn[0] : worn) as
    (Material & { transmission?: number }) | undefined
  return (
    !!material &&
    (material.transparent || material.alphaTest > 0 || (material.transmission ?? 0) > 0)
  )
}

/** The body a line passes through: the nearest of `node` and the nodes above it that has one — the
 *  actor a sound hangs on, whose own body the reference's trace ignores —, none for no node. */
function ownBody(session: PhysicsSession, node: Object3D | null) {
  for (let at = node; at; at = at.parent) {
    const id = session.engineIdOf(at)
    if (id >= 0) return id
  }
  return NO_INDEX
}

/** Every line on the physics: one scene query of `CAST_WORDS` each in one message, on the
 *  visibility channel, every channel blocked (`writeCastChannel`): a body that overlaps or ignores
 *  visibility lets it through. */
async function physicsLines(session: PhysicsSession, lines: Line[]) {
  const words = new Uint32Array(CAST_WORDS * lines.length)
  const reaches = lines.map(({ from, to, ignore }, k) => {
    const query = words.subarray(k * CAST_WORDS, (k + 1) * CAST_WORDS)
    const reach = length3(to.x - from.x, to.y - from.y, to.z - from.z) || 1
    const direction = [(to.x - from.x) / reach, (to.y - from.y) / reach, (to.z - from.z) / reach]
    writeCast(query, [from.x, from.y, from.z], direction, reach, ownBody(session, ignore))
    writeCastChannel(query)
    return reach
  })
  const hits = await session.cast(words)
  lines.forEach(({ settle }, k) => {
    const hit = hits.subarray(k * HIT_WORDS, (k + 1) * HIT_WORDS)
    const body = hit[HIT_AT.body]
    const object = body === NO_INDEX ? null : session.objectOf(body)
    settle(object ? { object, distance: hitFloat(hit, HIT_AT.fraction) * reaches[k] } : null)
  })
}

/** One line on what the world draws (`Engine.castRay`, every ray of a tick in one dispatch): the
 *  first surface met that does not let it through, past at most `THROUGH` that do. */
async function drawnLine(engine: Engine | undefined, { from, to, ignore }: Line) {
  const reach = length3(to.x - from.x, to.y - from.y, to.z - from.z)
  if (!engine || !(reach > 0)) return null
  const direction = new Vector3(to.x - from.x, to.y - from.y, to.z - from.z).divideScalar(reach)
  const filter = ignore ? { skip: [ignore] } : undefined
  let travelled = 0
  for (let pass = 0; pass < THROUGH; pass++) {
    const origin = new Vector3(from.x, from.y, from.z).addScaledVector(direction, travelled)
    const hit = await engine.castRay(new Ray(origin, direction.clone()), filter, {
      reach: reach - travelled,
    })
    if (!hit) return null
    travelled += hit.distance
    if (!letsThrough(hit.object) || pass === THROUGH - 1)
      return { object: hit.object, distance: travelled }
    travelled += PAST
    if (travelled >= reach) return null
  }
  return null
}

/**
 * THE LINE-OF-SIGHT QUERY OF ONE WORLD, on the visibility channel: what first blocks the line from
 * one point to another, or `null` when it is clear. Every line asked in one tick goes in one batch:
 * one scene query of the physics, when it is on — its bodies answer by their visibility response,
 * so a body that overlaps or ignores it (a pane of glass, a hedge set so) lets the line through —,
 * else one dispatch of the engine's ray query on what the world draws, where a blended, transmissive
 * or cut-out surface lets it through. `ignore` names the node a sound hangs on, as the reference
 * ignores a sound's owner: on what is drawn it is passed through with its subtree, on the physics
 * the nearest body at it or above it is. It needs nothing of the audio: the listener holds it, and
 * a line cast fetches no audio family. Once the world is let go (`dispose`), every line unanswered
 * and every line asked after is refused by name.
 */
export function createTracer(
  physics: () => PhysicsSession | null,
  engine: () => Engine | undefined,
) {
  let queue: Line[] = []
  const unanswered = new Set<Line>()
  let gone = false
  const flush = () => {
    const lines = queue
    queue = []
    const session = physics()
    if (session)
      void physicsLines(session, lines).catch(() => lines.forEach((line) => line.settle(null)))
    else
      for (const line of lines)
        void drawnLine(engine(), line).then(line.settle, () => line.settle(null))
  }
  return {
    line(from: TracePoint, to: TracePoint, ignore: Object3D | null = null) {
      return new Promise<SoundTraceHit | null>((answer, refuse) => {
        if (gone) return refuse(disposed())
        const settle = (hit: SoundTraceHit | null) => {
          unanswered.delete(line)
          answer(hit)
        }
        const line: Line = { from, to, ignore, settle, refuse }
        unanswered.add(line)
        if (!queue.length) queueMicrotask(flush)
        queue.push(line)
      })
    },
    /** The world let go: its lines unanswered refused, and every one asked after. */
    dispose() {
      gone = true
      queue = []
      for (const line of unanswered) line.refuse(disposed())
      unanswered.clear()
    },
  }
}
export type Tracer = ReturnType<typeof createTracer>
