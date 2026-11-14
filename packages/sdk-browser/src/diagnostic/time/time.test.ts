// The frame's time (`world.diagnostic.time`): closed, the frame path records, times and makes
// nothing; open, the readers' cadence is the timers', every frame files its row, the GPU samples
// join it, and the reader explains each interval on the display's refreshes with the CPU's stages
// and its own cost, from the one ring the CPU step readers read too.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  finishTimed,
  frameOf,
  mainSample as sample,
  outside as outsideWork,
  timedSession,
} from './gpu/imageTimer.fixture.ts'
import { HZ120 as REFRESH } from '../../frame/scale/scaleFit.fixture.ts'
import { createTimeRecord } from './record.ts'
import { besideView, fileGpuSample } from './filing.ts'
import { VIEW_ROLE } from '../why/names.ts'
import { openTime } from './window.ts'
import { NEVER, READER_EVERY } from './gpu/cadence.ts'
import { CPU_STEP } from './stage/cpuStepTable.ts'
import { setDebugMode } from '../../session/host/debugMode.ts'
import { backendTiming } from '../../frame/backend/backendApi.ts'
import { endCpuFrame, fileFrameTimeOf } from '../../frame/render/cpuSteps.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The page's address, its `search` reads counted: an address flag the frame path reads. */
function countSearches(t: TestContext) {
  let reads = 0
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: {
      get search() {
        reads++
        return ''
      },
    },
  })
  t.after(() => {
    if (had) Object.defineProperty(globalThis, 'location', had)
    else delete (globalThis as { location?: unknown }).location
  })
  return () => reads
}

/** One image of `rt` encoded, its passes timed at `timestamps` (ns) when sampled, and submitted. */
function image(rt: WebgpuPagesRuntime, f: ReturnType<typeof timedSession>['f'], ts: bigint[]) {
  const timer = rt.timing.gpuTiming!
  const encoder = timer.createEncoder(rt.run.frame)
  finishTimed(f, encoder, ts)
  timer.submitted(encoder, {})
}

test('closed, a frame records nothing, times nothing and makes nothing', (t) => {
  const { f, rt, time, device } = timedSession()
  const searches = countSearches(t)
  frameOf(rt, () => {
    image(rt, f, [1n, 2n])
    const outside = device.createCommandEncoder({ label: 'Trillion3D texture tiles' })
    device.queue.submit([finishTimed(f, outside, [3n, 4n]).buffer])
  })
  assert.equal(searches(), 0, 'no address read a frame')
  assert.equal(rt.timing.outside!.admitted, false, 'the work outside the images: no round runs')
  assert.equal(time.frames.rows, null, 'no row made')
  assert.equal(time.frames.filed + time.samples.filed + time.passes.filed, 0)
  assert.ok(
    f.passDescriptors.every((pass) => !pass?.timestampWrites),
    'no timestamp written',
  )
  assert.deepEqual(f.querySets, [], 'no query set')
  assert.equal(f.buffers.length, 0, 'no resolve, no readback')
  const stats = rt.timing.gpuTiming!.stats()
  assert.equal(stats.sampleEveryFrames, NEVER)
  assert.deepEqual(Object.values(stats.skippedFrames).filter(Boolean), [], 'nothing counted')
})

// The work outside the images was timed only while a reader was open: the pace and the render
// scale weighed a frame on the image alone whenever the panel was closed.
test('the automatic render scale times its images, and the work outside them for its weighing: nothing filed', async () => {
  const session = timedSession({ auto: true }),
    { f, rt, time } = session,
    heard: number[] = []
  Object.assign(rt.views.main.scale, { between: (ms: number) => heard.push(ms) })
  frameOf(rt, () => {
    image(rt, f, [10_000_000n, 26_900_000n])
    assert.equal(outsideWork(session, 3, 4), true, 'the work outside the images timed')
  })
  frameOf(rt) // its round closes as the next frame begins
  await rt.timing.gpuTiming!.flush()
  await rt.timing.outside!.state.reading
  assert.equal(rt.timing.gpuTiming!.stats().completedSamples, 1, "the controller's sample")
  assert.equal(time.samples.filed + time.passes.filed, 0, 'no sample filed for no reader')
  assert.deepEqual(heard, [1], "its 1 ms told to the render scale's controller")
})

test('a fixed render scale samples for the frame pace while it wants the frames’ cost, else none', () => {
  const { rt } = timedSession()
  const stats = () => rt.timing.gpuTiming!.stats().sampleEveryFrames
  const scale = rt.views.main.scale as { pacing?: boolean }
  assert.equal(stats(), NEVER, 'a loop on time times nothing')
  scale.pacing = true
  assert.equal(stats(), READER_EVERY, 'late frames, or a pace: one image in twelve')
  scale.pacing = false
  assert.equal(stats(), NEVER)
})

// The default fraction's guard steps on GPU times: a scale it held under the fraction, its loop on
// time at every refresh, timed nothing and stayed there; one in twelve read the middle of its nine
// newest times a second late, its frames over their interval meanwhile.
test('a fixed render scale the guard holds under its default fraction times every image, and the work outside the images', () => {
  const session = timedSession(),
    { rt } = session
  const stats = () => rt.timing.gpuTiming!.stats().sampleEveryFrames
  const scale = rt.views.main.scale as { guarding?: boolean; pacing?: boolean }
  let timed = true
  frameOf(rt, () => void (timed = outsideWork(session, 3, 4)))
  assert.deepEqual([stats(), timed], [NEVER, false], 'at the fraction, on time: nothing')
  scale.guarding = true
  frameOf(rt, () => void (timed = outsideWork(session, 3, 4)))
  assert.deepEqual([stats(), timed], [1, true], 'under it: every image, a round')
  scale.pacing = true
  assert.equal(stats(), 1, 'paced too: every image')
  scale.guarding = false
  assert.equal(stats(), READER_EVERY, 'paced at the fraction: one in twelve')
})

test('the timers sample at the smallest cadence asked: the readers, the stage profile, debug mode', () => {
  const { rt, time } = timedSession()
  const cadence = rt.timing.cadence!
  const often = openTime(time, { every: 1 }),
    rarely = openTime(time, { every: 30 })
  assert.deepEqual([time.readers.every, cadence.every], [1, 1], "the session follows its world's")
  often.close()
  assert.equal(cadence.every, 30)
  setDebugMode(true)
  assert.equal(cadence.every, READER_EVERY, "and the page's debug mode")
  setDebugMode(false)
  rarely.close()
  assert.deepEqual([time.readers.every, cadence.every], [NEVER, NEVER])
  const release = cadence.ask(3)
  assert.equal(cadence.every, 3)
  release()
  release()
  assert.equal(cadence.every, NEVER, 'a release counts once')
  const odd = cadence.ask(Number.NaN),
    three = cadence.ask(3)
  assert.equal(cadence.every, 1, 'no finite number asks every image')
  odd()
  odd()
  assert.equal(cadence.every, 3, "its release lets go of its own ask, never another's")
  three()
})

test("the boss's frame: 45 i/s, a 24.56 ms median, CPU 2.45, GPU 16.93 on a 120 Hz display", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  // Each frame's interval is the time the one before stayed on screen: 2, 3, 3 refreshes.
  const scale = rt.views.main.scale as { frameIntervalMs: number }
  for (const ms of [Number.NaN, 2 * REFRESH, 24.56, 3 * REFRESH]) {
    scale.frameIntervalMs = ms
    frameOf(rt)
  }
  for (const frame of [1, 2, 3]) fileGpuSample(time, rt.timing.timeSession, 0, sample(frame, 16.93))
  const { frame, images, gpu, quantumNs } = reader.read()!
  reader.close()
  assert.equal(Math.round(frame.rate!), 45, 'the rate is the mean interval inverted')
  assert.equal(frame.intervalMs!.p50, 24.56, 'the median, said as such')
  assert.deepEqual([frame.refreshes, frame.bound], [3, 'gpu'])
  assert.equal(frame.toNextRefreshMs!.toFixed(2), '0.26')
  assert.equal(Math.round(frame.rateAtNextRefresh!), 60)
  assert.ok(Math.abs(frame.waitMs! - (frame.intervalMs!.mean - 16.93)) < 1e-9, 'never CPU + GPU')
  assert.deepEqual(
    frame.shares.map(({ refreshes, share }) => [refreshes, share.toFixed(2)]),
    [
      [2, '0.33'],
      [3, '0.67'],
    ],
  )
  assert.deepEqual(
    images.slice(0, 3).map((one) => [one.frame, one.gpuMs, one.refreshes, one.bound]),
    [
      [1, 16.93, 2, 'gpu'],
      [2, 16.93, 3, 'gpu'],
      [3, 16.93, 3, 'gpu'],
    ],
    'each image its own refreshes: the shares and the images agree',
  )
  assert.equal(quantumNs, 100_000)
  assert.equal(gpu.stages.geometry.passes['Trillion3D visibility primary'].boundMs, 0.1)
  assert.equal(gpu.idleAtMost!.mean.toFixed(6), '0.400000', "the idle its frame's row took")
})

test('a frame its main view held is counted held by its verdict, its interval left out', () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  const scale = rt.views.main.scale as { frameIntervalMs: number }
  // The last frame waits for the next read: its interval is the frame after it's.
  const verdicts = ['drawn', 'heldOnAnswer', 'drawn', 'drawn', 'drawn'] as const
  verdicts.forEach((verdict, k) => {
    ;(rt.run as { frameVerdict: string }).frameVerdict = verdict
    scale.frameIntervalMs = k ? 2 * REFRESH : Number.NaN
    frameOf(rt)
  })
  const { frame, images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ frame: number, verdict, bound }) => [number, verdict, bound]),
    [
      [1, 'drawn', null],
      [2, 'heldOnAnswer', null],
      [2, 'drawn', null],
      [3, 'drawn', null],
    ],
    'held, the number stays; no GPU time, no bound said',
  )
  assert.deepEqual([frame.held, frame.intervalMs!.n], [1, 3])
})

test("the views drawn beside the main one leave the frame's row the main image's, each its own samples", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  const session = rt.timing.timeSession
  // The views beside it draw images, the first of each role at index 0: the number moves on
  // before the frame files its row.
  frameOf(rt, () => void (rt.run.frame = 5))
  // Their samples land after it, under the frame's round.
  const { round } = rt.timing
  fileGpuSample(time, session, besideView(VIEW_ROLE.pageView, 0), { ...sample(5, 3), round })
  fileGpuSample(time, session, besideView(VIEW_ROLE.planarReflection, 0), {
    ...sample(6, 2),
    round,
  })
  frameOf(rt)
  const { images, gpu } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ frame, gpuMs }) => [frame, gpuMs]),
    [[1, null]],
  )
  assert.deepEqual(
    Object.entries(gpu.views).map(([name, { mean }]) => [name, mean]),
    [
      ['pageView 0', 3],
      ['planarReflection 0', 2],
    ],
    'one entry per view, its role and index',
  )
  assert.equal(gpu.frame, null, "no view's time is the main image's")
})

test("a frame with no main view's entry, a capture's, files no round: no sample joins it, nor its frame's before", () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  frameOf(rt)
  const { round } = rt.timing
  // A capture's frame: its image drawn aside, no entry of the main view's, its row filed.
  endCpuFrame(rt)
  fileFrameTimeOf(rt, 1)
  fileGpuSample(time, rt.timing.timeSession, 0, { ...sample(1, 5), round })
  frameOf(rt)
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ cpuMs, gpuMs }) => [cpuMs, gpuMs]),
    [
      [2.45, 5],
      [1, null],
    ],
    "the main frame's sample its own row's",
  )
})

test('the CPU step readers and the frame time read one row a frame: the bound row, summed by stage', () => {
  const { rt, time } = timedSession()
  const steps = backendTiming(rt).openCpuSteps(),
    reader = openTime(time)
  const { row } = rt.timing.profiler
  row.fill(Number.NaN)
  row[CPU_STEP.encodeRestMs] = 1.2
  row[CPU_STEP.totalMs] = 2
  rt.timing.rowFilled = true
  frameOf(rt) // its close ranks the row, its frame files it
  frameOf(rt) // the frame read waits for the next: its interval is that frame's
  const read = reader.read()!
  const summary = steps.read()!
  reader.close()
  steps.close()
  assert.equal(time.frames.rows, null, 'the rows given back with the last reader')
  assert.equal(summary.frames, 1)
  assert.equal(summary.steps.totalMs!.p50, 2)
  assert.equal(read.cpu.encode.mean, 1.2)
  assert.equal(read.cpu.encode.boundMs, read.cpuClockMs, 'one bound summed: one clock step')
  assert.ok(read.cpu.diagnostic.n >= 1, "the instrument's own time, a CPU stage of its own")
})

test('a record no reader opened is made with nothing in it', () => {
  const time = createTimeRecord()
  assert.deepEqual([time.frames.rows, time.samples.rows, time.passes.rows], [null, null, null])
  assert.equal(time.readers.every, NEVER)
})
