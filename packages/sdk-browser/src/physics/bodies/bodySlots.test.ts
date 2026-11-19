// Whether the body an engine id names moves, as the physics made it: what a tyre's marks read of
// the ground it touches (`readWheelGrounds`), a cooked body no mesh names as well as a page's mesh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { CookedMadeBody } from '../cooked/cookedBodies.ts'
import type { Model, Placed } from '../tiles/tilePlace.ts'
import type { Bodied } from './bodied.ts'
import { createBodySlots } from './bodySlots.ts'

test('a body moves as the physics made it: a cooked one, which no mesh names, too; a tile never', () => {
  const slots = createBodySlots(8)
  const model = {} as Model
  /** A page's mesh of a body set as `physics`, its slot taken: its engine id. */
  const page = (physics: PhysicsOption) => {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = physics
    return slots.take({ mesh: mesh as Bodied, physics: mesh.physics! })
  }
  const cooked = slots.take({ model, body: { moves: null } as CookedMadeBody })
  const tile = slots.take({ model, tile: {} as Placed })
  assert.equal(slots.meshOf(cooked), null, 'no mesh names a cooked body')
  assert.equal(slots.moves(cooked), true, 'a cooked body is dynamic or kinematic')
  assert.equal(slots.moves(tile), false, 'a cooked tile is static')
  assert.equal(slots.moves(page('dynamic')), true)
  assert.equal(slots.moves(page('kinematic')), true)
  assert.equal(slots.moves(page('static')), false)
  assert.equal(
    slots.moves(page({ type: 'volume' })),
    true,
    'a page’s soft body moves, as a cooked one does',
  )
  slots.release(cooked & BODY_INDEX)
  assert.equal(slots.moves(cooked), false, 'nor an id whose body left its slot')
})
