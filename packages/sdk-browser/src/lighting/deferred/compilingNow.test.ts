// The programs in flight as a report of a load says them (`compilingNow`), read by the watches of a
// world's opening and first frame (`../../session/openWatch.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { compilingNow, track } from './compileLedger.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { microtaskTurns } from '../../../../../tests/kit/turns.ts'

/** What `compilingNow` says of `device`, in words. */
const words = (device: GPUDevice | undefined) => compilingNow(device).map(({ what }) => what)

test('the programs in flight are named for a report, the held first, a name once, eight at most', async () => {
  const device = {} as GPUDevice
  assert.deepEqual(words(undefined), [])
  assert.deepEqual(words(device), [], 'none in flight, nothing said')
  const compile = createDeferred<void>()
  const again = createDeferred<void>()
  track(device, compile.promise, false, 'ahead')
  track(device, again.promise, false, 'ahead')
  const held = createDeferred<void>()
  track(device, held.promise, true, 'held')
  assert.deepEqual(words(device), ['programs compiling: held, ahead'])
  for (let i = 0; i < 8; i++) track(device, compile.promise.then(), false, `p${i}`)
  assert.deepEqual(words(device), [
    'programs compiling: held, ahead, p0, p1, p2, p3, p4, p5 and 2 more',
  ])
  for (const { resolve } of [compile, again, held]) resolve()
  await microtaskTurns(5)
  assert.deepEqual(words(device), [])
})

test('a session names its own programs alone; the device names those of every session on it', async () => {
  const { device } = fakeDevice()
  const { device: one } = sessionHandle(device, '@t3d:1'),
    { device: other } = sessionHandle(device, '@t3d:2')
  const compile = createDeferred<void>()
  track(one, compile.promise, false, 'water')
  assert.deepEqual(words(one), ['programs compiling: water'])
  assert.deepEqual(words(other), [], 'another session waits for none of it')
  assert.deepEqual(words(device), ['programs compiling: water'])
  compile.resolve()
  await microtaskTurns(3)
  assert.deepEqual(words(device), [])
})

test('a compile that ends moves the count of its session and of its device, landed or refused, whatever the names', async () => {
  const { device } = fakeDevice()
  const { device: session } = sessionHandle(device, '@t3d:1')
  const [stays, lands, refused] = [0, 1, 2].map(() => createDeferred<void>())
  for (const { promise } of [stays, lands, refused]) track(session, promise, false, 'water')
  const done = () => [session, device].map((on) => compilingNow(on)[0].done)
  assert.deepEqual(done(), [0, 0])
  lands.resolve()
  await microtaskTurns(3)
  assert.deepEqual(done(), [1, 1])
  refused.reject(new Error('refused'))
  await microtaskTurns(3)
  assert.deepEqual(done(), [2, 2])
  stays.resolve()
})
