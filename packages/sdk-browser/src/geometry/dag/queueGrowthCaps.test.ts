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
import { createDagRuntime } from './runtime/runtime.ts'
import { cutBytes } from './cut/cutBuffers.ts'
import { hostStretches } from './hostStretches.fixture.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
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

// Tables made beside the cut and not in place yet are held on the device: the cut's bytes count them
// until they are put in place — then as the cut's own, those they replace let go — or freed.
test('the cut’s bytes count the tables made beside it until they are in place', async () => {
  installGpuGlobals()
  const packed = packDagSelection(placementField(8, 6)),
    gpu = fakeDevice({ ...BACKEND, packed })
  const resources = (await createDagResources(gpu.device, packed))!
  const cut = createDagRuntime(resources, { roots: hostStretches(packed).roots })
  const before = cut.gpuBytes!
  // Read as soon as the flags are made, while their growth still waits on the device's verdict.
  const label = resources.cutTables.flags.texture.label
  const made: number[] = []
  const { device } = gpu,
    create = device.createTexture.bind(device),
    pop = device.popErrorScope.bind(device)
  let fresh = false
  device.createTexture = (descriptor) => (
    (fresh ||= descriptor.label === label),
    create(descriptor)
  )
  device.popErrorScope = () => {
    if (fresh) made.push(cut.gpuBytes!)
    fresh = false
    return pop()
  }
  cut.holdLists({ nodes: 2, candidates: 4, visible: 1000 })
  cut.dispatch(createSelectionUniforms())
  await cut.growing
  const beside = cut.gpuBytes
  assert.ok(cut.commitGrownTables())
  assert.equal(beside, before + resources.cutTables.flags.bytes, 'the flags made beside counted')
  assert.deepEqual(made, [beside], 'from their making on')
  assert.equal(cut.gpuBytes, cutBytes(resources), 'in place: the cut’s own, none beside')
})
