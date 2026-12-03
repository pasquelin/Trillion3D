// A view aside's readback is judged against the caps its lists held when it was copied (#1618), as
// the main view's is (`dispatchRead.ts`, `MainCopy.listCaps`): a growth may put other lists in place
// while it is in flight. Defect this test catches: its peaks judged against the caps of the lists
// in place when it lands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { packDagSelection } from './pack/pack.ts'
import { createDagResources } from './resources.ts'
import { createDagRuntime } from './runtime/runtime.ts'
import { placementField } from './placement/placementTree.fixture.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { hostStretches } from './hostStretches.fixture.ts'

test('a view aside’s peaks are judged against the caps its lists held when it was copied', async () => {
  const packed = packDagSelection(placementField(8, 6)),
    gpu = fakeDevice({ ...BACKEND, packed })
  const resources = (await createDagResources(gpu.device, packed))!
  const judged: unknown[] = []
  resources.listFeedback = (_peaks, caps) => void judged.push(caps)
  const selection = createDagRuntime(resources, { roots: hostStretches(packed).roots })
  const aside = selection.aside()
  const copied = resources.listCaps
  const encoder = gpu.device.createCommandEncoder()
  aside.dispatch(createSelectionUniforms(), encoder)?.(true)
  gpu.device.queue.submit([encoder.finish()])
  // Other lists put in place while the readback is in flight.
  resources.listCaps = { nodes: 2, candidates: 4, visible: 8 }
  await aside.flush()
  assert.ok(judged.length > 0, 'its peaks judged')
  assert.ok(
    judged.every((caps) => caps === copied),
    'against the caps it was copied under',
  )
})
