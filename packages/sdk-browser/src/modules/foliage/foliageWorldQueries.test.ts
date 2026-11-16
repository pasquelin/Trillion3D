// A world's queries at once follow its foliage module's word as the world wires them
// (`worldMethods.ts`: whether the module runs, read from the world's modules, `WorldModules.runs`):
// on, answered; off, refused (`MODULE_OFF`); on again, answered — on a world `createWorld` makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { drawingWorld } from '../../session/world/drawingWorld.fixture.ts'

test('a world’s queries at once are refused while its foliage module is off, answered while it runs', (t) => {
  const world = drawingWorld(t)
  const ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  const box = { center: { x: 0, y: 0, z: 0 }, halfExtents: { x: 1, y: 1, z: 1 } }
  assert.equal(world.raycastNow(ray), null, 'on by default: answered, no surface read yet')
  world.modules.set('foliage', false)
  assert.throws(() => world.raycastNow(ray), { code: 'MODULE_OFF' })
  assert.throws(() => world.overlapNow(box), { code: 'MODULE_OFF' })
  world.modules.set('foliage', true)
  assert.equal(world.raycastNow(ray), null, 'on again: answered')
  assert.equal(world.overlapNow(box), null)
})
