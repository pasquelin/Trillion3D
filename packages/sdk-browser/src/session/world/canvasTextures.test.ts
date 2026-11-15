// The test world's canvas hands its textures as a page's does (`canvasOf`): never through the
// device's `createTexture`, which the session's ledger follows from its open — there, each frame's
// texture read as one the engine made and never destroyed, 20 a merge of a cell, and every measure
// of what a world keeps over its frames counted them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running } from './restyle.fixture.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'

test('the frames a world draws leave the device ledger holding what it held', async (t) => {
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor)
  await running(world, () => world.draws(floor))
  const live = () => gpuDeviceLedgerOf(world.gpu.device)!.snapshot().live
  const before = live()
  let frames = 0
  await running(world, () => ++frames >= 30)
  assert.equal(live(), before, '30 frames, as many resources live')
})
