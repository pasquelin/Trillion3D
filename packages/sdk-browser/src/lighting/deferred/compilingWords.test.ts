// The programs in flight as a report of a load says them (`compilingWords`), read by the watches of a
// world's opening and first frame (`../../session/openWatch.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { compilingWords, track } from './compileLedger.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { microtaskTurns } from '../../../../../tests/kit/turns.ts'

test('the programs in flight are named for a report, the held first, a name once, eight at most', async () => {
  const device = {} as GPUDevice
  assert.deepEqual(compilingWords(undefined), [])
  assert.deepEqual(compilingWords(device), [], 'none in flight, nothing said')
  const compile = createDeferred<void>()
  const again = createDeferred<void>()
  track(device, compile.promise, false, 'ahead')
  track(device, again.promise, false, 'ahead')
  const held = createDeferred<void>()
  track(device, held.promise, true, 'held')
  assert.deepEqual(compilingWords(device), ['programs compiling: held, ahead'])
  for (let i = 0; i < 8; i++) track(device, compile.promise.then(), false, `p${i}`)
  assert.deepEqual(compilingWords(device), [
    'programs compiling: held, ahead, p0, p1, p2, p3, p4, p5 and 2 more',
  ])
  for (const { resolve } of [compile, again, held]) resolve()
  await microtaskTurns(5)
  assert.deepEqual(compilingWords(device), [])
})

test('a session names its own programs alone; the device names those of every session on it', async () => {
  const { device } = fakeDevice()
  const { device: one } = sessionHandle(device, '@t3d:1'),
    { device: other } = sessionHandle(device, '@t3d:2')
  const compile = createDeferred<void>()
  track(one, compile.promise, false, 'water')
  assert.deepEqual(compilingWords(one), ['programs compiling: water'])
  assert.deepEqual(compilingWords(other), [], 'another session waits for none of it')
  assert.deepEqual(compilingWords(device), ['programs compiling: water'])
  compile.resolve()
  await microtaskTurns(3)
  assert.deepEqual(compilingWords(device), [])
})
