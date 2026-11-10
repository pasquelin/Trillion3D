// The engine's one way to a pipeline (`fullscreen.ts`): a pipeline a frame binds is compiled off the
// thread before the frame, which waits for it held rather than compiling it; and no new module of
// the source makes one synchronously.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import {
  chainCompiled,
  chainPending,
  preparedComputePipeline,
  preparedPipeline,
  started,
} from './fullscreen.ts'
import { RETRY_MS } from '../../gpu/core/backoff.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { pipelinesCompiling, pipelinesSettled, takeRefusals } from './compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gatedDevice } from './gatedDevice.fixture.ts'
import { computeDescriptor, fakeClock, refusingDevice, triangle } from './fullscreen.fixture.ts'
import { startedComputeStages } from '../../gpu/core/computeStages.ts'
import { createKernel } from '../surfaceCache/kernel.ts'
import { dictionaries } from '../../../../../tests/kit/assert/fastProperties.ts'

test('an asked pipeline compiles off the thread once, the frames waiting until it landed', async () => {
  const { device, compiled, land, renderPipelines } = gatedDevice()
  const pipeline = preparedPipeline(device, triangle('asked'))
  assert.equal(pipelinesCompiling(device), false, 'nothing asked, nothing awaited')
  assert.equal(started(pipeline), pipeline)
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits for it')
  assert.ok(pipelinesSettled(device), 'prepare does')
  assert.equal(pipelinesSettled(device, true), undefined)
  pipeline.ask()
  void pipeline.prepare()
  assert.equal(pipelinesCompiling(device), true, 'the frames of its device wait for it')
  assert.equal(pipeline.ready, false)
  const settled = pipelinesSettled(device)
  assert.ok(settled)
  await land()
  await settled
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(pipeline.ready, true)
  assert.equal(pipeline.get(), renderPipelines[0], 'the frame binds the one compiled off it')
  assert.deepEqual(compiled, { sync: 0, async: 1 }, 'one compile, none on the frame')
  assert.equal(pipelinesSettled(device), undefined)
})

test('a refused compile is said once to the frames, never asked again by them', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  pipeline.ask()
  await pipelinesSettled(device)
  pipeline.ask()
  assert.equal(pipelinesCompiling(device), false, 'a refusal holds no frame')
  assert.equal(compile.asked, 1)
  // Within its wait, prepare is no stale refusal: it settles with the scheduled retry.
  const within = pipeline.prepare()
  let settledEarly = false
  within.then(
    () => (settledEarly = true),
    () => (settledEarly = true),
  )
  assert.equal(pipeline.prepare(), within, 'every asker shares the scheduled retry')
  await Promise.resolve()
  assert.equal(settledEarly, false, 'nothing is heard before the retry')
  assert.equal(compile.asked, 1, 'and nothing is built')
  tick(RETRY_MS)
  await assert.rejects(within, /NO/, 'the retry refused anew')
  assert.equal(compile.asked, 2)
})

test('a prepare asked within the wait of a refusal is resolved by the retry that lands', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  let asked = 0
  device.createComputePipelineAsync = async (descriptor) => {
    if (asked++ === 0) throw new GPUPipelineError('NO', { reason: 'internal' })
    return device.createComputePipeline(descriptor)
  }
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  await assert.rejects(pipeline.prepare(), /NO/, 'the first refusal is heard')
  const within = pipeline.prepare()
  tick(RETRY_MS)
  await within
  assert.equal(pipeline.ready, true)
  assert.equal(asked, 2)
})

test('a host without the pipeline error class classifies a refusal by its name, and never throws', async () => {
  const { device } = fakeDevice()
  const real = globalThis.GPUPipelineError
  const refusal = Object.assign(new Error('NO'), { name: 'GPUPipelineError', reason: 'validation' })
  const compile = refusingDevice(device, () => refusal)
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  delete (globalThis as { GPUPipelineError?: unknown }).GPUPipelineError
  try {
    await assert.rejects(pipeline.prepare(), /NO/)
    assert.equal(pipeline.unavailable, true, 'a validation refusal by name is for good')
  } finally {
    globalThis.GPUPipelineError = real
  }
  assert.equal(compile.asked, 1)
})

test('started is the pipeline start: a refused pipeline within its wait is not built again', async () => {
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  assert.equal(started(pipeline), pipeline)
  await pipelinesSettled(device)
  started(pipeline)
  await pipelinesSettled(device)
  assert.equal(compile.asked, 1)
})

test('a device that refuses the stage refuses the compile, never throws at the one asking', async () => {
  const { device } = fakeDevice({ failCompute: true })
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  assert.doesNotThrow(() => started(pipeline))
  await pipelinesSettled(device)
  assert.equal(pipeline.ready, false)
})

test('a program keyed by what decides each pipeline makes each once, on its own descriptor', async () => {
  const { device, compiled, land, renderPipelines } = gatedDevice()
  const made: string[] = []
  const program = preparedPipelines((key: string) => {
    made.push(key)
    return preparedPipeline(device, triangle(key))
  })
  assert.equal(program.of('a'), program.of('a'))
  program.of('b').ask()
  program.of('b').ask()
  const both = Promise.all([program.of('a').prepare(), pipelinesSettled(device)])
  await land()
  await both
  assert.deepEqual(made, ['a', 'b'])
  assert.deepEqual([...program.keys()], ['a', 'b'])
  assert.deepEqual(
    renderPipelines.map(({ label }) => label),
    ['b', 'a'],
  )
  assert.deepEqual(compiled, { sync: 0, async: 2 })
})

test('a frame that gets there first skips the pipeline, never compiling it nor a twin of the compile in flight', async () => {
  const { device, compiled, land } = gatedDevice()
  const asked = preparedPipeline(device, triangle('asked'))
  asked.ask()
  assert.equal(asked.get(), undefined, 'compiling: skipped')
  const never = preparedPipeline(device, triangle('never asked'))
  assert.equal(never.get(), undefined, 'nothing asked it: skipped, and asked now')
  assert.equal(pipelinesCompiling(device), true, 'the frames wait for both')
  await land()
  await pipelinesSettled(device)
  assert.equal(pipelinesCompiling(device), false)
  assert.ok(asked.get() && never.get())
  assert.deepEqual(compiled, { sync: 0, async: 2 }, 'two compiles, none on the frame')
})

test('a started pipeline holds no frame and is pending until it lands; refused, it is skipped by the frames and tried again by a timer', async (t) => {
  const tick = fakeClock(t)
  const { device } = fakeDevice()
  const compile = refusingDevice(device)
  const pipeline = preparedComputePipeline(device, computeDescriptor)
  assert.equal(pipeline.pending, false)
  assert.equal(chainPending(pipeline), false)
  assert.equal(chainCompiled(pipeline), false, 'started now, not compiled')
  assert.equal(pipeline.pending, true, 'in flight')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for a started pipeline')
  await pipelinesSettled(device)
  assert.equal(pipeline.pending, false, 'refused: neither compiled nor in flight')
  assert.equal(pipeline.ready, false)
  assert.equal(pipeline.get(), undefined, 'a frame skips it')
  assert.equal(pipeline.start(), pipeline)
  await pipelinesSettled(device)
  assert.equal(compile.asked, 1, 'a refused pipeline is not started again at once')
  tick(RETRY_MS)
  assert.equal(pipeline.pending, true, 'the timer tried it again')
  await pipelinesSettled(device)
  assert.equal(compile.asked, 2, 'tried again, off the thread')
  assert.equal(takeRefusals(device)?.length, 1, 'said once')
  assert.equal(pipelinesCompiling(device), false, 'a refusal holds no frame')
})

test('every asker of a pipeline in flight shares its one compile', async () => {
  const { device, compiled, land } = gatedDevice()
  const pipeline = preparedPipeline(device, triangle('shared'))
  const first = pipeline.prepare(),
    second = pipeline.prepare()
  pipeline.ask()
  assert.equal(first, second, 'one promise in flight, reused')
  await land()
  await Promise.all([first, second])
  assert.deepEqual(compiled, { sync: 0, async: 1 })
})

/** The modules that still make a pipeline synchronously: the one way itself. A module may leave this
 *  list, never join it. */
const STILL_SYNCHRONOUS = ['lighting/deferred/fullscreen.ts']
const SYNC_CREATE = /\.create(?:Render|Compute)Pipeline\(/

test('no new module makes a pipeline synchronously', () => {
  const root = new URL('../../', import.meta.url)
  const sources = (readdirSync(root, { recursive: true }) as string[]).filter(
    (file) => file.endsWith('.ts') && !/\.(test|fixture|perf|browser)\.ts$/.test(file),
  )
  const making = sources.filter((file) =>
    SYNC_CREATE.test(readFileSync(new URL(file, root), 'utf8')),
  )
  assert.deepEqual(
    making.filter((file) => !STILL_SYNCHRONOUS.includes(file)),
    [],
  )
})

test('a prepared pipeline, compute stages and a surface cache kernel keep fast properties, compiled', async () => {
  const { device } = fakeDevice()
  for (let made = 0; made < 2; made++) {
    const render = preparedPipeline(device, triangle(`fast ${made}`)),
      compute = preparedComputePipeline(device, { ...computeDescriptor, label: `fast ${made}` })
    const module = device.createShaderModule({ code: '' })
    const layout = device.createPipelineLayout({ bindGroupLayouts: [] })
    const stages = startedComputeStages(device, `fast ${made}`, layout, module, ['a', 'b'])
    const kernel = createKernel(device, `fast ${made}`, '', ['main'], [])
    await Promise.all([render.prepare(), compute.prepare()])
    await pipelinesSettled(device)
    assert.ok(render.ready && compute.ready && stages.ready && kernel.ready, 'compiled')
    assert.deepEqual(dictionaries({ render, compute, stages, kernel }), [], `made ${made}`)
  }
})
