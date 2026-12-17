// A terrain's material changed in a world: its colliders' bodies are their own samples, static,
// so the new material changes their matter alone — sent in place, never a body made again with
// every sample of its field.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CommandWriter } from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { fakePhysicsWorld } from '../../physics/kit.fixture.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { hasBody, type Bodied } from '../../physics/bodies/bodied.ts'

test("a terrain's new material sends its colliders' matter in place, no body made again", async (t) => {
  const { scene, physics, worker, restore } = await fakePhysicsWorld()
  try {
    const { terrain, frame } = bareTerrain({ components: [2, 2], grain: 16 })
    scene.add(terrain)
    frame([16, 50, 16])
    physics.time(1 / 60)
    physics.frame()
    const sent = worker.words.length
    const added = t.mock.method(CommandWriter.prototype, 'add'),
      removed = t.mock.method(CommandWriter.prototype, 'remove'),
      matter = t.mock.method(CommandWriter.prototype, 'material')
    terrain.material = Object.assign(new Material('meshStandard'), { friction: 0.25 })
    physics.time(1 / 60)
    physics.frame()
    assert.equal(worker.words.length, sent + 1, 'the frame sent its commands')
    assert.equal(removed.mock.callCount(), 0, 'no collider let go')
    assert.equal(added.mock.callCount(), 0, 'none made again')
    assert.deepEqual(
      matter.mock.calls.map((call) => call.arguments[1]),
      [0.25, 0.25, 0.25, 0.25],
      "each collider's friction, the material's",
    )
  } finally {
    physics.dispose()
    restore()
  }
})

test("a collider's physics set again, as a page applies what it changed in place, makes its body again", async (t) => {
  const { scene, physics, restore } = await fakePhysicsWorld()
  try {
    const { terrain, frame } = bareTerrain({ components: [2, 2], grain: 16 })
    scene.add(terrain)
    frame([16, 50, 16])
    physics.time(1 / 60)
    physics.frame()
    const collider = terrain.children.find((child) => hasBody(child)) as Bodied
    const added = t.mock.method(CommandWriter.prototype, 'add'),
      removed = t.mock.method(CommandWriter.prototype, 'remove')
    const body = collider.physics
    collider.physics = body
    physics.time(1 / 60)
    physics.frame()
    assert.equal(removed.mock.callCount(), 1, 'its body let go')
    assert.equal(added.mock.callCount(), 1, 'and made again, of its field as it stands')
  } finally {
    physics.dispose()
    restore()
  }
})
