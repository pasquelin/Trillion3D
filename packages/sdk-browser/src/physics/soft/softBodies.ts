import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { SOFT_VERTEX_WORDS } from '../../../../sdk-core/src/physics/soft/softLayout.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import { softBodyOf } from '../../../../sdk-core/src/physics/soft/softBody.ts'
import {
  writeSoft,
  type SoftBodyRecord,
} from '../../../../sdk-core/src/physics/soft/softCommands.ts'
import { bodyCollision } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { readPoints } from '../../../../sdk-core/src/world/geometry/bounds.ts'
import type { Bodied } from '../bodies/bodied.ts'

type Pose = { position: ArrayLike<number>; quaternion: ArrayLike<number> }

/** The refusal of soft body `what`, made at scale `at` and placed at another: the physics module scales no soft
 *  body once made. `names` say which. */
export const rescaledSoft = (what: string, at: ArrayLike<number>, names: Record<string, unknown>) =>
  new EngineError(
    'PHYSICS_FAILED',
    `The soft body ${what} was made at scale ${Array.from(at).join(', ')}: it is placed at another.`,
    names,
  )

/**
 * Writes the SOFT command of body `id`, made with the options `p` over the matter `matter` of its
 * material or its cooked collider, placed by `pose` and simulated at `scale`: a page-built and a
 * cooked soft body mapped alike. Its options win over the matter, as `obj.physics` wins. SOFT has
 * no flags word: its `flags` (`flagsOf`), when any, follow in FLAGS.
 */
export function writeSoftBody(
  writer: CommandWriter,
  id: number,
  p: ObjectPhysics,
  matter: { friction: number; restitution: number },
  pose: Pose & Pick<SoftBodyRecord, 'scale' | 'carries'>,
  record: SoftBodyRecord['record'],
  flags: number,
) {
  writeSoft(writer, {
    ...{ id, ...pose },
    ...{
      friction: p.friction ?? matter.friction,
      restitution: p.restitution ?? matter.restitution,
    },
    ...{ gravityScale: p.gravityScale, linearDamping: p.damping.linear },
    filter: writer.filter(
      bodyCollision({
        ...{ type: 'dynamic', sensor: p.sensor, decorative: p.decorative },
        collision: p.collision,
      }),
      false,
    ),
    ...{ settings: p.soft!, record },
  })
  if (flags) writer.flags(id & BODY_INDEX, flags)
}

/** The soft body drawn into each geometry. */
const drawers = new WeakMap<Geometry, Mesh>()
/** Each geometry's shape at rest, as the page gave it: the positions a soft body draws its
 *  simulated places into (`drawSoft`) read once, before the first draws over them, so that every
 *  body made from them again — at another scale, or by the session opened again on new
 *  envelopes — rests in the page's shape, not in the one it was last drawn bent into. By the
 *  positions' attribute: a new one the page gives is read anew. */
const rests = new WeakMap<object, Float32Array>()

/** The rest shape of `geometry`'s positions (`rests`), kept the first time it is asked. */
function restOf(geometry: Geometry) {
  const position = geometry.getAttribute('position')
  if (!position) return undefined
  let rest = rests.get(position)
  if (!rest) rests.set(position, (rest = Float32Array.from(readPoints(position))))
  return rest
}
/**
 * Writes the SOFT command of `mesh`, a soft body placed at `pose` and scaled by `size`, simulated
 * in fixed steps of `step` seconds: its slot claimed with its vertices counted against the
 * budget, its vertex map kept in `maps`, its `flags` written; going on from the soft body
 * `carries` names, made at another scale, when given. Returns the slot. A geometry another soft
 * body draws itself into is refused.
 */
export function addSoftBody(
  writer: CommandWriter,
  mesh: Bodied,
  pose: Pose,
  size: { x: number; y: number; z: number },
  claim: (collisionBytes: number, softVertices: number) => number,
  maps: (Uint32Array | null)[],
  flags: number,
  step: number,
  carries?: number,
) {
  const p = mesh.physics,
    other = drawers.get(mesh.geometry)
  if (other && other !== mesh && other.geometry === mesh.geometry && other.physics?._host)
    throw new EngineError(
      'PHYSICS_FAILED',
      `The soft body ${mesh.name || '(unnamed)'} shares its geometry with ${other.name || 'another'}: give each its own (geometry.clone()).`,
      { name: mesh.name, shares: other.name },
    )
  drawers.set(mesh.geometry, mesh)
  const settings = { ...p.soft!, mass: p.mass }
  const record = softBodyOf(mesh.geometry, size, settings, step, restOf(mesh.geometry))
  const id = claim(0, record.vertices.length / SOFT_VERTEX_WORDS)
  // Its vertices move every step: uploaded in place, never cut into pages again.
  mesh.geometry.usage = 'dynamic'
  const scale = [size.x, size.y, size.z] as const
  const placed = { ...pose, scale, carries }
  writeSoftBody(writer, id, p, physicsMatterOf(mesh.material), placed, record, flags)
  maps[id & BODY_INDEX] = record.map
  return id & BODY_INDEX
}
