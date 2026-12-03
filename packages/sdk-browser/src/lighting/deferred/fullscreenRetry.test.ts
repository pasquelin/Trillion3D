// A refused compile of the engine's one way to a pipeline: tried again after a growing wait, by a timer, with the reasons that make it final.
import test from 'node:test'
import assert from 'node:assert/strict'
import { preparedComputePipeline } from './fullscreen.ts'
import { MAX_RETRY_MS, RETRY_MS } from '../../gpu/core/backoff.ts'
import { onRetryLanded, pipelinesSettled, takeRefusals } from './compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { computeDescriptor, fakeClock, refusingDevice } from './fullscreen.fixture.ts'

// The refusals below are made before any fake device installs WebGPU's error classes.
installGpuGlobals()

test('a refused compile is tried again after a growing wait, and never one the device refused for what the pipeline is', async (t) => {
  const tick = fakeClock(t)
  const refusedBy = (error: unknown, atOnce = false) => {
    const { device } = fakeDevice()
    const counted = { asked: 0 }
    device.createComputePipelineAsync = (() => {
      counted.asked++
      if (atOnce) throw error
      return Promise.reject(error)
    }) as typeof device.createComputePipelineAsync
    return { device, counted, pipeline: preparedComputePipeline(device, computeDescriptor) }
  }
  const waiting = async ({ device, pipeline }: ReturnType<typeof refusedBy>, ms: number) => {
    // A frame binds the pipeline meanwhile: it is in use, the timer tries it.
    pipeline.get()
    tick(ms)
    await pipelinesSettled(device)
  }
  for (const [what, error, atOnce] of [
    [
      'a pipeline refused for validation',
      new GPUPipelineError('NO', { reason: 'validation' }),
      false,
    ],
    ['a missing feature', new TypeError('NO'), false],
    ['a build that throws a TypeError at once', new TypeError('NO'), true],
    ['a ReferenceError', new ReferenceError('NO'), false],
    ['a RangeError', new RangeError('NO'), false],
    ['a plain Error', new Error('NO'), false],
    ['a plain Error thrown at once', new Error('NO'), true],
  ] as const) {
    const validation = refusedBy(error, atOnce)
    validation.pipeline.start()
    await pipelinesSettled(validation.device)
    await waiting(validation, RETRY_MS)
    await waiting(validation, MAX_RETRY_MS)
    assert.equal(validation.counted.asked, 1, `${what} is the device answer: not tried again`)
    await assert.rejects(validation.pipeline.prepare(), error as Error, `${what}: refused again`)
    assert.equal(
      validation.counted.asked,
      1,
      `${what}: prepare builds nothing once refused for good`,
    )
  }
  const internal = refusedBy(new GPUPipelineError('NO', { reason: 'internal' }))
  internal.pipeline.start()
  await pipelinesSettled(internal.device)
  await waiting(internal, RETRY_MS)
  assert.equal(internal.counted.asked, 2, 'tried again after the first wait')
  await waiting(internal, RETRY_MS)
  assert.equal(internal.counted.asked, 2, 'the wait doubled')
  await waiting(internal, RETRY_MS)
  assert.equal(internal.counted.asked, 3)
  for (let at = 0; at < 10; at++) await waiting(internal, MAX_RETRY_MS)
  assert.ok(
    internal.counted.asked >= 10,
    'a refusal that keeps coming is tried on, at a long interval',
  )
  assert.equal(takeRefusals(internal.device)?.length, 1, 'said once')
})

test('a creation thrown at once gets the verdict of a rejected one, on the async path and at the call alike: a TypeError is final, a DOMException is tried again', async (t) => {
  const tick = fakeClock(t)
  const asked = async (asyncPipelines: boolean, fail: () => Promise<never>) => {
    const { device } = fakeDevice({ asyncPipelines })
    let count = 0
    const counting = () => (count++, fail())
    if (asyncPipelines) device.createComputePipelineAsync = counting
    else device.createComputePipeline = counting as never
    const pipeline = preparedComputePipeline(device, computeDescriptor)
    pipeline.start()
    await pipelinesSettled(device)
    pipeline.get()
    tick(RETRY_MS)
    await pipelinesSettled(device)
    return count
  }
  const thrown = (error: Error) => () => {
    throw error
  }
  for (const asyncPipelines of [true, false]) {
    assert.equal(
      await asked(asyncPipelines, thrown(new TypeError('NO'))),
      1,
      `async ${asyncPipelines}: final`,
    )
    assert.equal(
      await asked(asyncPipelines, thrown(new DOMException('NO', 'OperationError'))),
      2,
      `async ${asyncPipelines}: a DOMException thrown at the call is tried again, as a rejected one`,
    )
  }
  assert.equal(
    await asked(true, () => Promise.reject(new DOMException('NO', 'OperationError'))),
    2,
    'a scope popped out of turn is no verdict on the pipeline',
  )
})

test('reading ready starts nothing: a refused compile is tried again by a timer once a frame used its pipeline', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  pipeline.start()
  await pipelinesSettled(device)
  for (let read = 0; read < 1000; read++) void pipeline.ready
  assert.equal(compile.asked, 1, 'reading ready, however often, asks nothing')
  assert.equal(pipeline.get(), undefined, 'a frame skips it, and the pipeline is in use')
  tick(RETRY_MS - 1)
  assert.equal(compile.asked, 1, 'the wait is not over')
  tick(1)
  assert.equal(compile.asked, 2, 'the timer ends the wait with a try')
  await pipelinesSettled(device)
})

test('a refused compile that lands on a retry is heard, a first compile is not: a view at rest is redrawn with the pipeline that landed', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  let heard = 0
  const stop = onRetryLanded(device, () => heard++)
  const make = () => preparedComputePipeline(device, computeDescriptor)
  const first = make()
  compile.refuse = false
  first.start()
  await pipelinesSettled(device)
  assert.equal(first.ready, true)
  assert.equal(heard, 0, 'a first compile redraws through the frames waiting for it, not here')
  compile.refuse = true
  const retried = make().start()
  await pipelinesSettled(device)
  assert.equal(retried.refused, true)
  retried.get()
  compile.refuse = false
  tick(RETRY_MS)
  await pipelinesSettled(device)
  assert.equal(retried.ready, true, 'the retry landed')
  assert.equal(heard, 1, 'and it is heard once')
  stop()
  takeRefusals(device)
})

// What a part that waits for its programs before it shows reads (the sky's landing): a compile
// that ended, landed or refused, never one in flight nor one not started.
test("a compile ended once it landed or was refused, a retry's wait included", async () => {
  const landing = fakeDevice()
  const landed = preparedComputePipeline(landing.device, computeDescriptor)
  assert.equal(landed.ended, false, 'not started')
  landed.start()
  assert.equal(landed.ended, false, 'in flight')
  await pipelinesSettled(landing.device)
  assert.equal(landed.ended, true, 'landed')
  const refusing = fakeDevice()
  refusing.device.createComputePipelineAsync = (() =>
    Promise.reject(new Error('NO'))) as typeof refusing.device.createComputePipelineAsync
  const refused = preparedComputePipeline(refusing.device, computeDescriptor)
  refused.start()
  await pipelinesSettled(refusing.device)
  assert.equal(refused.ended, true, 'refused')
})
