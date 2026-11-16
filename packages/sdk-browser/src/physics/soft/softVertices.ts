// The soft bodies' drawn vertices: each simulated state kept in two steps by slot, every frame
// drawn at the bodies' time into the page's geometry or a compiled model's source.
import { receiveSoftSource } from '../../modules/deformation/soft/engine.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { SOFT_STATE_WORDS } from '../../../../sdk-core/src/physics/soft/softLayout.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { computeNormals } from '../../../../sdk-core/src/world/geometry/normals.ts'
import { normalCorners } from '../../../../sdk-core/src/world/geometry/corners.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import type { TickRecords } from '../protocol.ts'
import { createTwoSteps, drawEach, eachRecord } from '../step/twoSteps.ts'
import { lerpArray } from '../../../../math/src/scalar/reals.ts'

/** Whether a soft body is drawn now (`drawSoft`): a guard of the draw's own call, which names no
 *  body — the draw writes its one mesh's attributes alone, so a change heard meanwhile is its. */
let drawingSoft = false
/** Whether a change heard now is a soft body drawn where it is: no new shape to simulate. */
export const drawnBySoft = () => drawingSoft

/** Draws `mesh` where its soft body is: its geometry's positions, and its float normals
 *  when it carries some, rewritten in place from `vertices`, one simulated place per vertex; the
 *  normals made of every triangle that names a vertex, whatever the draw range (`normalCorners`). */
function drawSoft(mesh: Mesh, vertices: Float32Array) {
  const { geometry } = mesh,
    { position, normal } = geometry.attributes
  if (position?.kind !== 'attribute' || position.array.length !== vertices.length) return
  drawingSoft = true
  try {
    position.array.set(vertices)
    position.needsUpdate = true
    const normals = normal?.kind === 'attribute' ? normal.array : null
    const floats = normals instanceof Float32Array || normals instanceof Float64Array
    if (!floats || normals.length !== vertices.length) return
    computeNormals(vertices, normalCorners(geometry), normals)
    normal!.needsUpdate = true
  } finally {
    drawingSoft = false
  }
}

/** A soft body's simulated vertices, two states (`../step/twoSteps.ts`, 3 numbers a vertex), under its
 *  engine id. */
type SoftState = { id: number; from: Float32Array; to: Float32Array }

type SoftBodies = Pick<ReturnType<typeof createPhysicsBodies>, 'softMap' | 'slots'>

/** The source of the compiled model's soft body `id`, or none. */
function softSourceOf(bodies: SoftBodies, id: number) {
  const owner = bodies.slots.of(id)
  return owner && 'soft' in owner ? owner.soft.source : undefined
}

/** The page's soft body `id` — its mesh, the `physics` it was made with, whatever the mesh holds
 *  since, and its vertex map —, or none. */
function softPageOf(bodies: SoftBodies, id: number) {
  const owner = bodies.slots.of(id)
  if (!owner || !('mesh' in owner)) return null
  const map = bodies.softMap(id & BODY_INDEX)
  return map ? { mesh: owner.mesh, physics: owner.physics, map } : null
}

/** The page's soft body drawn at `vertices`, one simulated place per vertex of its map, into the
 *  `physics.vertices` it was made with and its mesh's geometry. */
function drawPage(page: NonNullable<ReturnType<typeof softPageOf>>, vertices: Float32Array) {
  const { mesh, physics, map } = page
  // Made again from another geometry, it takes the new one's vertex count.
  if (physics.vertices?.length !== map.length * 3)
    physics.vertices = new Float32Array(map.length * 3)
  const out = physics.vertices
  for (let v = 0; v < map.length; v++)
    for (let k = 0; k < 3; k++) out[v * 3 + k] = vertices[map[v] * 3 + k]
  drawSoft(mesh, out)
}

/**
 * The soft bodies' drawn vertices (`SOFT_STATE_WORDS` records): each one's simulated vertices kept
 * in two states by slot (`../step/twoSteps.ts`), and each frame every vertex of a soft body's geometry
 * drawn at the bodies' time, on the line between the two places of the simulated vertex it maps
 * to, in `physics.vertices`, its geometry drawn there (`drawSoft`); a compiled model's at the same
 * places (`receiveSoftSource`). A record naming a body that left is skipped.
 */
export function createSoftVertices(bodies: SoftBodies, capacity: number) {
  const steps2 = createTwoSteps(capacity)
  const bySlot: (SoftState | undefined)[] = []
  /** The simulated vertices drawn, grown to the most a soft body held. */
  let drawn = new Float32Array(0)
  const sourceOf = (id: number) => softSourceOf(bodies, id)
  const meshOf = (id: number) => softPageOf(bodies, id)
  /** Whether the soft body `id` is still simulated: a page's or a compiled model's. */
  const drawable = (id: number) => !!(sourceOf(id) || meshOf(id))
  /** Draws the soft body in `slot` at `t` of its step. */
  const draw = (slot: number, t: number) => {
    const { id, from, to } = bySlot[slot]!,
      source = sourceOf(id),
      page = meshOf(id)
    let vertices = to
    if (t !== 1) {
      if (drawn.length < to.length) drawn = new Float32Array(to.length)
      vertices = drawn.subarray(0, to.length)
      lerpArray(vertices, from, to, t)
    }
    if (source) receiveSoftSource(source, vertices)
    if (!page) return
    drawPage(page, vertices)
  }
  const drawAll = drawEach(draw)
  /** Whether the soft body kept in `slot` is still simulated; one gone gives its states back. */
  const alive = (slot: number) => {
    const state = bySlot[slot]
    if (state && drawable(state.id)) return true
    bySlot[slot] = undefined
    return false
  }
  return {
    /** A tick's records, after `steps` fixed steps; returns how many it kept. */
    receive(records: TickRecords | null, steps: number) {
      let kept = 0
      steps2.begin(steps)
      if (records)
        eachRecord(records, SOFT_STATE_WORDS, 3, (id, newest, before) => {
          if (!drawable(id)) return
          const slot = id & BODY_INDEX
          let state = bySlot[slot]
          const fresh = state?.id !== id || state.to.length !== newest.length
          if (fresh) {
            const size = newest.length
            bySlot[slot] = state = { id, from: new Float32Array(size), to: new Float32Array(size) }
          }
          if (steps2.record(slot, state!, newest, before, fresh)) kept++
        })
      steps2.end((slot) => draw(slot, 1))
      return kept
    },
    /** Draws every moving soft body at `t` of its step (`along`), `waiting` while the page waits
     *  for the worker's next state; whether any is still on its way. */
    apply: (t: number, waiting: boolean) => steps2.apply(t, waiting, alive, drawAll),
  }
}
