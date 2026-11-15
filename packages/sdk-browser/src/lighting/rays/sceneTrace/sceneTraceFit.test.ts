// The scene trace's fit to the device (`ensureSceneTrace`): a trace one of whose buffers would not
// bind whole, or would pass the device's largest buffer, is not made, and says why.

import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { createMaskHold } from './sceneMaskHold.ts'
import { ensureSceneTrace, sceneTraceWords } from './sceneTraceResources.ts'
import { fileOf } from './sceneTraceTable.fixture.ts'

test('a trace one of whose buffers would not bind whole on the device is not made, said why, the trace held given back', () => {
  const { device, destroyed } = fakeDevice()
  const file = fileOf()
  const hold = createMaskHold()
  const most = maxOf(Object.values(sceneTraceWords(file, 3))) * 4
  const limits = device.limits as { maxStorageBufferBindingSize: number; maxBufferSize: number }
  limits.maxStorageBufferBindingSize = most
  const held = ensureSceneTrace(undefined, device, file, 3, undefined, hold).sceneTrace
  assert.ok(held, 'a trace whose largest buffer binds whole')
  const gone = destroyed.length
  // A device's limits never move: the trace held is made again only once it no longer fits, its
  // placements past its room, and the larger one would not bind.
  const refused = ensureSceneTrace(held, device, file, 64, undefined, hold)
  assert.equal(refused.sceneTrace, undefined)
  assert.match(refused.why!, /bind past the device's storage limit/)
  destroyRetired(device)
  assert.ok(destroyed.length > gone, 'the trace held given back')
  limits.maxStorageBufferBindingSize = most
  limits.maxBufferSize = most - 4
  assert.equal(
    ensureSceneTrace(undefined, device, file, 3, undefined, hold).sceneTrace,
    undefined,
    'nor past its largest buffer',
  )
})
