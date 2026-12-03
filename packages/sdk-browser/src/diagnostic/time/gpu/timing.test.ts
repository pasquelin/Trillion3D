import { PART_ALIGN, timedDevice } from './imageTimer.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuTiming } from './timing.ts'
import { READBACKS } from './encoder.ts'
import { plant } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'

/** A timed device with a timing over it, the samples it reports gathered. */
function timingOf(supported = true) {
  const f = timedDevice(supported),
    samples: any[] = []
  const timer = createGpuTiming(f.device, {
    onSample(sample) {
      samples.push(sample)
    },
  })
  return { f, samples, timer }
}

test('an image spanning two encoders yields one sample whose passes carry their own duration in submission order', async () => {
  const { f, samples, timer } = timingOf()
  const selection = timer.createEncoder(1)
  selection.beginComputePass({ label: 'selection' }).end()
  selection.finish()
  const render = timer.createEncoder(1)
  render.beginRenderPass({ label: 'lighting', colorAttachments: [] }).end()
  render.finish()
  assert.equal(f.passDescriptors[0]!.timestampWrites!.beginningOfPassWriteIndex, 0)
  assert.equal(f.passDescriptors[1]!.timestampWrites!.beginningOfPassWriteIndex, PART_ALIGN)
  const order = 'compute selection, resolve, copy, render lighting, resolve, copy'
  assert.equal(f.commands.join(', '), order, 'each encoder resolves its part, then copies it')
  const part = (k: number) => `${k} 2 @${k * 8} -> ${k * 8} x16`
  assert.deepEqual(
    f.resolves.map(
      ({ first, count, offset }, k) =>
        `${first} ${count} @${offset} -> ${f.copies[k].toOffset} x${f.copies[k].size}`,
    ),
    [part(0), part(PART_ALIGN)],
  )
  assert.equal(timer.isSampled(selection), true)
  // What the device measured, where each part's copy landed: 1 → 3 ms, then 4 → 7 ms.
  const [selected, rendered] = f.copies
  plant(selected.to, selected.toOffset, [1000000n, 3000000n])
  plant(rendered.to, rendered.toOffset, [4000000n, 7000000n])
  timer.submitted(render, { submission: 7 })
  await timer.flush()
  assert.equal(samples.length, 1)
  assert.equal(samples[0].frame, 1)
  assert.equal(samples[0].submission, 7)
  assert.deepEqual(samples[0].passes, [
    { name: 'selection', gpuMs: 2, ownMs: 2, beginMs: 0, endMs: 2 },
    { name: 'lighting', gpuMs: 3, ownMs: 3, beginMs: 3, endMs: 6 },
  ])
  assert.equal(samples[0].totalMs, 5)
  // The enclosing duration is the first beginning to the last end — 1 ms to 7 ms — of which 2 ms and
  // 3 ms are the two submissions and the remaining 1 ms is the host between them, never GPU work.
  assert.equal(samples[0].frameMs, 6)
  assert.deepEqual(samples[0].submissions, [
    { part: 0, passes: 1, spanMs: 2 },
    { part: 1, passes: 1, spanMs: 3 },
  ])
  assert.equal(samples[0].hostGapMs, 1)
  // No image before it was sampled: no idle to measure (`idleBetween.test.ts`).
  assert.equal(samples[0].idleBetweenMs, null)
  timer.dispose()
  assert.equal(
    f.destroyed.length,
    1 + 1 + READBACKS,
    'the sets, the resolve buffer and the readbacks',
  )
})
test('unsupported timestamps allocate nothing and report no sample', () => {
  const { f, samples, timer } = timingOf(false)
  const encoder = timer.createEncoder(1)
  encoder.beginComputePass({ label: 'plain' })
  encoder.finish()
  timer.submitted(encoder, { frame: 1 })
  assert.equal(timer.supported, false)
  assert.equal(f.buffers.length, 0)
  assert.equal(f.passDescriptors[0]!.timestampWrites, undefined)
  assert.deepEqual(samples, [])
  assert.equal(timer.stats().skippedFrames.unsupported, 1)
  timer.dispose()
})
test('missing or reversed timestamps invalidate only that pass and the next image stays measurable', async () => {
  const { f, samples, timer } = timingOf()
  const encoder = timer.createEncoder(1)
  encoder.beginComputePass({ label: 'empty' }).end()
  encoder.beginComputePass({ label: 'lighting' }).end()
  encoder.finish()
  plant(f.buffers[1], 0, [1000000n, 0n, 4000000n, 7000000n])
  timer.submitted(encoder, { frame: 1 })
  await timer.flush()
  assert.equal(samples[0].passes[0].gpuMs, null)
  assert.equal(samples[0].passes[0].reason, 'invalid-timestamps')
  assert.equal(samples[0].passes[1].gpuMs, 3)
  assert.equal(samples[0].totalMs, null)
  assert.equal(timer.supported, true)
  const next = timer.createEncoder(61)
  next.beginComputePass({ label: 'next' }).end()
  next.finish()
  // The device runs the next image after the last, so its timestamps follow it.
  plant(f.buffers[1], 0, [8000000n, 10000000n])
  timer.submitted(next, { frame: 61 })
  await timer.flush()
  assert.equal(samples[1].totalMs, 2)
  timer.dispose()
})
test('an unsubmitted part, a busy readback and a failed mapping each leave the timing usable and counted', async () => {
  const { f, samples, timer } = timingOf()
  const orphan = timer.createEncoder(1)
  orphan.beginComputePass({ label: 'never submitted' }).end()
  const render = timer.createEncoder(1)
  render.beginComputePass({ label: 'render' }).end()
  render.finish()
  f.buffers[1].mapAsync = async () => {
    throw Error('MAP_FAILED')
  }
  timer.submitted(render, { frame: 1 })
  const busy = timer.createEncoder(61)
  busy.beginComputePass({ label: 'busy' })
  assert.equal(f.passDescriptors.at(-1)!.timestampWrites, undefined)
  await timer.flush()
  assert.equal(samples[0].totalMs, null)
  assert.match(String(samples[0].error), /MAP_FAILED/)
  assert.equal(timer.supported, false)
  const stats = timer.stats()
  assert.equal(stats.droppedSamples, 1)
  assert.equal(stats.skippedFrames.busy, 1)
  assert.equal(timer.stats(), stats, 'nothing moved: the same record, none made')
  timer.dispose()
})
test('the sampling cadence bounds how many images are measured, each with its neighbour, and an observer failure never stops it', async () => {
  const f = timedDevice(),
    samples: any[] = []
  const timer = createGpuTiming(f.device, {
    sampleEveryFrames: 3,
    onSample(sample) {
      samples.push(sample)
      throw new Error('OBSERVER_FAILURE')
    },
  })
  const before = timer.stats()
  for (let frame = 0; frame < 9; frame++) {
    const encoder = timer.createEncoder(frame)
    encoder.beginComputePass({ label: 'opaque' }).end()
    encoder.finish()
    timer.submitted(encoder, { frame })
    await timer.flush()
  }
  const stats = timer.stats()
  // Images 0, 3 and 6 at the cadence, and 1, 4 and 7 after them for the idle between.
  assert.deepEqual(
    samples.map((sample) => sample.frame),
    [0, 1, 3, 4, 6, 7],
  )
  assert.equal(stats.sampledFrames, 6)
  assert.equal(stats.completedSamples, 6)
  assert.equal(stats.skippedFrames.interval, 3)
  assert.equal(stats.pending, 0)
  assert.deepEqual(
    [before.sampledFrames, before.skippedFrames.interval],
    [0, 0],
    "a result held is the caller's own: the reads after do not rewrite it",
  )
  timer.dispose()
})
// The name a pass without label falls back to: no declaration names it (`passLabels.test.ts`).
test('a timed pass without label is named after the method that began it', async () => {
  const { samples, timer } = timingOf()
  const encoder = timer.createEncoder(1)
  encoder.beginRenderPass({ colorAttachments: [] }).end()
  encoder.beginComputePass().end()
  encoder.finish()
  timer.submitted(encoder, { frame: 1 })
  await timer.flush()
  const names = samples[0].passes.map((pass: { name: string }) => pass.name)
  assert.deepEqual(names, ['beginRenderPass', 'beginComputePass'])
  timer.dispose()
})
