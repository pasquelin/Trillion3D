// A soft body drawn by its tick's records (`createSoftVertices`): a cloth in its slot over a vertex
// map, and the records a tick brings of it. For the soft vertices' tests (`softPage.test.ts`,
// `softVerticesAlloc.test.ts`).
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { createBodySlots } from '../bodies/bodySlots.ts'
import { createSoftVertices } from './softVertices.ts'

/** A cloth of `geometry` in its slot, its geometry vertices mapped to the simulated vertices `map`
 *  names; its engine `id`, and the soft vertices drawn of its records (`createSoftVertices`). */
export function drawnCloth(geometry = plane(), map = Uint32Array.of(1, 0, 0)) {
  const mesh = new Mesh(geometry, new Material('meshStandard'))
  const physics = new ObjectPhysics({ type: 'cloth' })
  mesh.physics = physics
  const slots = createBodySlots(10)
  const id = slots.take({ mesh: mesh as Bodied, physics })
  const bodies = { slots, softMap: (index: number) => (index === (id & BODY_INDEX) ? map : null) }
  return { mesh, physics, id, soft: createSoftVertices(bodies, 10) }
}

/** Records of body 9 (one vertex, gone) and body `id` (its vertices at `places`, three numbers
 *  each). */
export function softRecords(id: number, places: number[]) {
  const words = new Uint32Array(2 + 3 + 2 + places.length)
  words.set([9, 1], 0)
  words.set([id, places.length / 3], 5)
  new Float32Array(words.buffer).set(places, 7)
  return words
}
