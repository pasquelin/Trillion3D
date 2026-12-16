// The test world's canvas hands its textures as a page's does (`canvasOf`): never through the
// device's `createTexture`, which the session's ledger follows from its open — there, each frame's
// texture read as one the engine made and never destroyed, 20 a merge of a cell, and every measure
// of what a world keeps over its frames counted them —, a canvas made after the open as well.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { canvasOf, engineWorld } from './engineWorld.fixture.ts'
import { running } from './restyle.fixture.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'

/** The engine's world over the mock device once a floor draws, and how many resources its
 *  device's ledger holds live. */
async function drawnFloor(t: Parameters<typeof engineWorld>[0]) {
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor)
  await running(world, () => world.draws(floor))
  return { world, live: () => gpuDeviceLedgerOf(world.gpu.device)!.snapshot().live }
}

test('the frames a world draws leave the device ledger holding what it held', async (t) => {
  const { world, live } = await drawnFloor(t)
  const before = live()
  let frames = 0
  await running(world, () => ++frames >= 30)
  assert.equal(live(), before, '30 frames, as many resources live')
})

test('a canvas made once the session opened hands no texture the ledger follows', async (t) => {
  const { world, live } = await drawnFloor(t)
  const before = live()
  const context = canvasOf(world.gpu.device).getContext('webgpu')!
  for (let frame = 0; frame < 10; frame++) context.getCurrentTexture()
  assert.equal(live(), before, '10 textures of a late canvas, as many resources live')
})
