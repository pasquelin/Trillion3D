// A running session holding a reflection capture makes its cube array on the mock device as on a browser's: as many cubes as the
// captures ask, the device's array layers bounding them (`capture.ts`), never a frame stopped on a size it cannot read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'

test('a session holding a reflection capture makes its cube array and goes on drawing', async (t) => {
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor)
  await running(world, () => world.draws(floor))
  world.runtime.explorer!.addReflectionCapture({ id: 'hall', influenceRadius: 5 })
  const cubes = () =>
    world.gpu.textures.filter(({ label }) => label?.startsWith('Trillion3D reflection captures'))
  await running(world, () => cubes().length > 0)
  assert.equal(cubes()[0].depthOrArrayLayers, 6, 'one cube for the one capture')
  assert.deepEqual(world.said.failed, [])
})
