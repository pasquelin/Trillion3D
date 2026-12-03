// The lists' caps the session asks, laid out once (`holdListCaps`, `queueDagGrowth`): asked again
// every frame while the flags laid out for them are made beside the cut and once they are in place,
// they ask no second table. Defect this test catches: the caps asked compared with those the cut
// held before its growth, the same flags made again after each commit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from './placement/placementTree.fixture.ts'
import { packDagSelection } from './pack/pack.ts'
import { createDagResources } from './resources.ts'
import { commitGrownTables, holdListCaps, tablesHeld } from './queueGrowth.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

test('caps asked every frame lay the flags out once: while they are made, and once in place', async () => {
  installGpuGlobals()
  const packed = packDagSelection(placementField(8, 6)),
    gpu = fakeDevice({ ...BACKEND, packed })
  const resources = (await createDagResources(gpu.device, packed))!
  const state = createDagRuntimeState()
  const label = resources.cutTables.flags.texture.label
  let made = 0
  const create = gpu.device.createTexture.bind(gpu.device)
  gpu.device.createTexture = (descriptor) => (
    descriptor.label === label && made++,
    create(descriptor)
  )
  // Caps below the field's nodes and pages: the flags take another shape.
  const caps = { nodes: 2, candidates: 4, visible: 1000 }
  // Each frame: the session's caps held, then the cut's dispatch asks what grows.
  const frame = () => {
    holdListCaps(resources, state, caps)
    tablesHeld(resources, state)
  }
  frame()
  assert.ok(state.growing, 'the flags laid out for the caps are made beside the cut')
  frame()
  await state.growing
  frame()
  assert.ok(commitGrownTables(state), 'put in place at a frame’s entry')
  assert.equal(resources.listCaps, caps)
  for (let k = 0; k < 3; k++) frame()
  await state.growing
  assert.equal(commitGrownTables(state), false, 'nothing more made')
  assert.equal(made, 1, 'one table for one change of caps')
})
