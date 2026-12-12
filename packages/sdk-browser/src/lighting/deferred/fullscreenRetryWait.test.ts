// The wait of a refused compile: time and not frames, who hears the retry, who is settled, and a lost device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { compileOf, compilesOf, preparedComputePipeline } from './fullscreen.ts'
import { JITTER, MAX_RETRY_MS, RETRY_MS } from '../../gpu/core/backoff.ts'
import {
  onRetryLanded,
  pipelinesCompiling,
  pipelinesSettled,
  retryAfter,
  swapsSettled,
  takeRefusals,
  trackOutcome,
} from './compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { computeDescriptor, fakeClock, refusingDevice } from './fullscreen.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('the wait of a refused compile is time, not frames: frames entering retry nothing, a still view is retried by the timer alone', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  pipeline.get()
  for (let frame = 0; frame < 5000; frame++) pipeline.get()
  assert.equal(compile.asked, 1, 'any number of frames entering is no time passing')
  tick(RETRY_MS)
  assert.equal(compile.asked, 2, 'the time passing is, with no frame entering')
  await pipelinesSettled(device)
  assert.equal(pipeline.refused, true)
  takeRefusals(device)
})

test('a prepare asked within the wait is not followed by pipelinesSettled: preparation goes on, the caller alone waits for the retry, resolved by one that lands and rejected by one refused anew', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  assert.equal(pipelinesSettled(device), undefined, 'a refusal nobody awaits is settled')
  const first = pipeline.prepare()
  assert.equal(
    pipelinesSettled(device),
    undefined,
    'a prepare waiting for the retry is no compile preparation waits for',
  )
  assert.equal(pipelinesCompiling(device), false, 'and holds no frame')
  tick(RETRY_MS)
  await assert.rejects(first, /NO/, 'the retry refused anew rejects it')
  const second = pipeline.prepare()
  compile.refuse = false
  tick(2 * RETRY_MS)
  await second
  assert.equal(pipeline.ready, true, 'the retry that lands resolves it')
  takeRefusals(device)
})

test('a stage waiting for its retry is no compile asked ahead: a set move tracked over its list settles a page’s read before the retry’s timer fires', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const waiting = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  assert.equal(waiting.refused && !waiting.pending, true, 'refused, its retry waiting')
  compile.refuse = false
  const other = preparedComputePipeline(device, {
    ...computeDescriptor,
    compute: { ...computeDescriptor.compute, entryPoint: 'other' },
  })
  // The move's compiles, tracked as programs swapped in (`setMoveHeld`).
  let landed = 0
  trackOutcome(
    device,
    compilesOf([waiting, other]) ?? [],
    'swapped',
    'move',
    () => landed++,
    () => undefined,
  )
  let settled = false
  void swapsSettled(device)?.then(() => (settled = true))
  await turns(1)
  assert.equal(settled, true, 'a page’s read waits for no retry')
  assert.equal(landed, 1, 'the move lands with the compile it asked')
  assert.equal(compileOf(waiting), undefined, 'the stage waiting asks nothing')
  assert.equal(compile.asked, 2, 'nor is it compiled before its timer')
  tick(RETRY_MS)
  await pipelinesSettled(device)
  assert.equal(waiting.ready, true, 'its timer retries it, and it lands')
  takeRefusals(device)
})

test('a refused pipeline still referenced is retried by its timer whatever its use, nobody getting it: the retry lands and redraws', async (t) => {
  const tick = fakeClock(t)
  for (const first of ['prepare', 'start', 'ask', 'get'] as const) {
    const { device } = fakeDevice()
    const compile = refusingDevice(device)
    const pipeline = preparedComputePipeline(device, computeDescriptor)
    let redraws = 0
    const stop = onRetryLanded(device, () => redraws++)
    if (first === 'prepare') void pipeline.prepare().catch(() => undefined)
    else pipeline[first]()
    await pipelinesSettled(device)
    assert.equal(compile.asked, 1, `${first}: nothing retries it before its timer`)
    compile.refuse = false
    tick(10 * MAX_RETRY_MS)
    await pipelinesSettled(device)
    assert.equal(compile.asked, 2, `${first}: the timer retried it with no use since`)
    assert.equal(pipeline.ready, true, `${first}: and it landed`)
    assert.equal(redraws, 1, `${first}: the view is told to redraw`)
    stop()
    takeRefusals(device)
  }
})

test('a pipeline refused at rest after its last use is retried by its timer and lands', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  let heard = 0
  const stop = onRetryLanded(device, () => heard++)
  compile.refuse = false
  tick(RETRY_MS)
  await pipelinesSettled(device)
  assert.equal(pipeline.ready, true, 'retried with no use since the refusal')
  assert.equal(heard, 1, 'and the view at rest is told to redraw')
  stop()
  takeRefusals(device)
})

test('the wait is spread by a quarter either way, so that refusals of one moment do not come back together', async (t) => {
  const tick = fakeClock(t, 0)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  pipeline.get()
  tick(RETRY_MS * (1 - JITTER) - 1)
  assert.equal(compile.asked, 1)
  tick(1)
  assert.equal(compile.asked, 2, 'the shortest wait of the spread')
  await pipelinesSettled(device)
  takeRefusals(device)
})

test('a lost device refuses for good: no retry on a dead device, none heard, a prepare refused again', async (t) => {
  const tick = fakeClock(t)
  const gpu = fakeDevice()
  const { device } = gpu
  claimGpuDevice(device, deviceOwner())
  let heard = 0
  const compile = refusingDevice(device, () => new DOMException('NO', 'OperationError'))
  const stop = onRetryLanded(device, () => heard++)
  const pipeline = preparedComputePipeline(device, computeDescriptor).start()
  await pipelinesSettled(device)
  assert.equal(pipeline.unavailable, false, 'a DOMException is tried again while the device lives')
  const waiting = pipeline.prepare()
  gpu.lose()
  await Promise.resolve()
  assert.equal(pipeline.unavailable, true, 'the loss makes the refusal final')
  tick(MAX_RETRY_MS)
  await assert.rejects(waiting, /NO/, 'who waited for the retry is not left waiting')
  assert.equal(compile.asked, 1, 'nothing is tried on a dead device')
  await assert.rejects(pipeline.prepare(), /NO/)
  assert.equal(compile.asked, 1)
  stop()
  takeRefusals(device)
  // A device lost before the refusal: final at once.
  const dead = fakeDevice()
  claimGpuDevice(dead.device, deviceOwner())
  dead.lose()
  await Promise.resolve()
  refusingDevice(dead.device, () => new DOMException('NO', 'OperationError'))
  const late = preparedComputePipeline(dead.device, computeDescriptor)
  late.start()
  await pipelinesSettled(dead.device)
  await Promise.resolve()
  assert.equal(late.unavailable, true, 'a device lost before the refusal: final')
  takeRefusals(dead.device)
})

test('a retry nobody names any more settles the prepare that waits for it with the refusal, never leaving it pending', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const real = globalThis.WeakRef
  globalThis.WeakRef = class {
    deref() {
      return undefined
    }
  } as unknown as typeof WeakRef
  let lost = 0,
    retried = 0
  try {
    retryAfter(
      () => retried++,
      RETRY_MS,
      () => lost++,
    )
  } finally {
    globalThis.WeakRef = real
  }
  t.mock.timers.tick(RETRY_MS)
  assert.deepEqual([retried, lost], [0, 1])
})
