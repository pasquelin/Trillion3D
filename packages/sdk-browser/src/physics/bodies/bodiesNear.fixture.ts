// The world of slots the moving bodies' tests read (`bodiesNear.test.ts` and its sibling): a page's mesh
// taking a slot, its velocity, and the rows the near bodies are read into.
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Bodied } from './bodied.ts'
import { type NearSources } from './bodiesNear.ts'
import { createBodySlots, type SlotOwner } from './bodySlots.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'

export const SIZE = 16

/** A world of slots: `page` takes a mesh of `physics` at `at` reaching `reach`, moving at `v`. */
export function world() {
  const slots = createBodySlots(SIZE),
    velocity = new Float32Array(SIZE * 6)
  const page = (physics: PhysicsOption, at: number[], reach: number, v: number[]) => {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = physics
    mesh.position.set(at[0], at[1], at[2])
    const owner: SlotOwner = { mesh: mesh as Bodied, physics: mesh.physics!, reach }
    const index = slots.take(owner) & BODY_INDEX
    velocity.set(v, index * 6)
    return index
  }
  const sources: NearSources = { slots, velocity, character: null }
  return { slots, velocity, page, sources }
}

export const rows = (out: Float32Array, n: number) =>
  Array.from({ length: n }, (_, k) =>
    Array.from(out.subarray(k * NEAR_BODY_FLOATS, (k + 1) * NEAR_BODY_FLOATS)),
  )
