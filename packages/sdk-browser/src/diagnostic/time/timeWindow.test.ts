// A reader's window of the frame's time (`window.ts`): each frame's interval lands in one read,
// whatever the reads' cadence, and each frame's GPU time with it, the frames whose samples are in
// flight — of any session — left for a later read with every frame after them; the GPU times of a
// read are its frames' samples alone; every bound covers the differences its value sums; the
// timer's tallies count the frames read, the first of them included.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  finishTimed,
  frameOf,
  mainSample,
  outside,
  sampledImage,
  timedSession,
} from './gpu/imageTimer.fixture.ts'
import { createTimeRecord } from './record.ts'
import { besideView, fileGpuSample } from './filing.ts'
import { openTime } from './window.ts'
import { VIEW_ROLE } from '../why/names.ts'
import { HZ120 } from '../../frame/scale/scaleFit.fixture.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

test('a reader that reads after every frame gets every interval, each in one read', () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  const scale = rt.views.main.scale as { frameIntervalMs: number }
  const intervals: (number | null)[] = [],
    rates: (number | null)[] = []
  for (let k = 0; k < 6; k++) {
    scale.frameIntervalMs = 25 + k
    frameOf(rt)
    const { images, frame } = reader.read()!
    appendAll(
      intervals,
      images.map(({ intervalMs }) => intervalMs),
    )
    rates.push(frame.rate)
  }
  reader.close()
  assert.deepEqual(intervals, [26, 27, 28, 29, 30], 'each frame its own, the last one next read')
  assert.deepEqual(
    rates.slice(1).map((rate) => Math.round(rate!)),
    [38, 37, 36, 34, 33],
  )
})

test("every bound covers the differences its value sums: the instrument's clock reads, a view's submissions, the idle's spans", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time),
    session = rt.timing.timeSession
  frameOf(rt)
  frameOf(rt, () => {
    // The frame before's samples land: a view's image in two submissions, and the main image
    // with two spans of the work outside the images taken off its idle.
    const parts = [0, 1].map((part) => ({ part, passes: 1, spanMs: 1.5 }))
    fileGpuSample(time, session, besideView(VIEW_ROLE.pageView, 0), {
      ...mainSample(2, 3),
      round: 1,
      submissions: parts,
    })
    fileGpuSample(time, session, 0, { ...mainSample(1, 5), idleSpans: 2 })
  })
  frameOf(rt)
  const { cpu, gpu, cpuClockMs } = reader.read()!
  reader.close()
  // The frame before's empty round of the work outside the images, the two samples, the row.
  assert.equal(cpu.diagnostic.boundMs, 4 * cpuClockMs, 'one clock step per difference: four')
  assert.equal(gpu.views['pageView 0'].boundMs.toFixed(6), '0.200000', 'one quantum a submission')
  assert.equal(gpu.idleAtMost!.boundMs.toFixed(6), '0.300000', 'and one a span taken off the gap')
})

test("the timer's tallies count the frames read: a one-frame window its own image", async () => {
  const { f, rt, time } = timedSession()
  const reader = openTime(time)
  const image = () => {
    const timer = rt.timing.gpuTiming!
    const encoder = timer.createEncoder(rt.run.frame)
    finishTimed(f, encoder, [1n, 2n])
    timer.submitted(encoder, {})
  }
  frameOf(rt, image)
  frameOf(rt, image)
  await reader.flush()
  reader.read()
  frameOf(rt)
  await reader.flush()
  const one = reader.read()!
  reader.close()
  assert.equal(one.images.length, 1)
  assert.equal(one.gpu.sampledFrames, 1, 'its image sampled, counted from the frame before it')
})

test("a reader that reads every frame gets every sampled image's GPU time, each once", async () => {
  const { f, rt, time } = timedSession()
  const reader = openTime(time)
  const timer = rt.timing.gpuTiming!
  const reported: (readonly [number, number | null])[] = []
  const read = () =>
    appendAll(
      reported,
      reader.read()!.images.map(({ frame, gpuMs }) => [frame, gpuMs] as const),
    )
  // The samples land two frames after their image, as a page's: read every frame meanwhile.
  for (let k = 1; k <= 6; k++) {
    frameOf(rt, () => {
      const encoder = timer.createEncoder(rt.run.frame)
      finishTimed(f, encoder, [BigInt(k) * 10n ** 7n, BigInt(k) * 10n ** 7n + 3_000_000n])
      timer.submitted(encoder, {})
    })
    read()
    if (k % 2 === 0) await timer.flush()
  }
  await reader.flush()
  frameOf(rt)
  read()
  reader.close()
  const sampled = reported.filter(([, gpuMs]) => gpuMs !== null)
  assert.deepEqual(
    reported.map(([frame]) => frame),
    [1, 2, 3, 4, 5, 6],
    'every frame once, in order',
  )
  assert.equal(sampled.length, timer.stats().completedSamples, 'every sample landed, reported')
  assert.ok(sampled.every(([, gpuMs]) => gpuMs === 3))
})

test("a session's frames wait for its samples in flight, another's after them too: each read whole, once", async () => {
  const time = createTimeRecord()
  const a = timedSession({ time }),
    b = timedSession({ time })
  const reader = openTime(time)
  frameOf(b.rt, () => sampledImage(b, 10, 16))
  frameOf(a.rt)
  frameOf(a.rt)
  assert.deepEqual(reader.read()!.images, [], "B's image in flight: its frame and the next wait")
  await reader.flush()
  frameOf(b.rt) // B's round closes: its work outside the images all in
  frameOf(a.rt)
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ frame, gpuMs }) => [frame, gpuMs]),
    [
      [1, 6],
      [1, null],
      [2, null],
    ],
    "B's frame with its GPU time, then A's",
  )
})

test("a read's GPU times are its frames' samples alone: a frame left for the next read keeps its own", async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  frameOf(rt, () => sampledImage(session, 10, 16))
  await reader.flush()
  const first = reader.read()!
  frameOf(rt)
  const second = reader.read()!
  reader.close()
  assert.deepEqual([first.images.length, first.gpu.frame], [0, null], 'its interval awaited')
  assert.deepEqual([second.images[0].gpuMs, second.gpu.frame?.n], [6, 1])
})

test('a reader opened after another closed reads no sample of a frame before it', async () => {
  const session = timedSession()
  const { rt, time } = session
  const closed = openTime(time)
  frameOf(rt, () => sampledImage(session, 10, 16))
  closed.close()
  const reader = openTime(time)
  await reader.flush()
  frameOf(rt)
  frameOf(rt)
  const { images, gpu } = reader.read()!
  reader.close()
  assert.equal(images.length, 1)
  assert.equal(gpu.frame, null, "the image the closed reader saw is no frame of this one's")
})

test('two sessions alternating: each frame its interval, from the next frame of its own session', () => {
  const time = createTimeRecord()
  const a = timedSession({ time }),
    b = timedSession({ time })
  const reader = openTime(time)
  for (let k = 0; k < 4; k++) {
    frameOf(a.rt)
    frameOf(b.rt)
  }
  const { images, frame } = reader.read()!
  reader.close()
  assert.equal(images.length, 6, "each session's last frame waits: its round under way")
  assert.ok(images.every(({ intervalMs }) => intervalMs === 2 * HZ120))
  assert.equal(Math.round(frame.rate!), 60)
})

test("two sessions read after each frame: a session's last row waits for its next, no interval lost", () => {
  const time = createTimeRecord()
  const a = timedSession({ time }),
    b = timedSession({ time })
  const reader = openTime(time, { every: 12 })
  const intervals: (number | null)[] = []
  const read = () =>
    appendAll(
      intervals,
      reader.read()!.images.map(({ intervalMs }) => intervalMs),
    )
  for (let k = 0; k < 6; k++) {
    frameOf(a.rt)
    read()
    frameOf(b.rt)
    read()
  }
  reader.close()
  assert.equal(intervals.length, 10, "each session's last frame left for its next")
  assert.ok(
    intervals.every((ms) => ms === 2 * HZ120),
    'every one its interval',
  )
})

test('two sessions: a frame whose round is under way waits for it, read with its work outside the images', async () => {
  const time = createTimeRecord()
  const a = timedSession({ time }),
    b = timedSession({ time })
  const reader = openTime(time)
  const read: (number | null)[] = []
  for (let k = 0; k < 4; k++) {
    frameOf(a.rt, () => outside(a, 1, 2))
    await reader.flush()
    frameOf(b.rt)
    appendAll(
      read,
      reader.read()!.images.map(({ outsideMs }) => outsideMs),
    )
  }
  reader.close()
  assert.deepEqual(read, [1, 0, 1, 0, 1, 0], "A's tiles, B's none: no round read under way")
})

test('a frame asked and not drawn spent its time all the same: its CPU time counts, a held one’s none', () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  for (const [verdict, cpuMs] of [
    ['drawn', 2],
    ['notDrawn', 5],
    ['still', 9],
    ['drawn', 3],
    // The last row waits for the next frame's interval: read with it.
    ['still', 1],
  ] as const) {
    rt.run.frameVerdict = verdict
    frameOf(rt, () => {}, cpuMs)
  }
  const { frame } = reader.read()!
  reader.close()
  assert.equal(frame.cpuMs?.n, 3, 'the drawn frames and the one not drawn, not the held one')
  assert.equal(frame.cpuMs?.max, 5)
})
