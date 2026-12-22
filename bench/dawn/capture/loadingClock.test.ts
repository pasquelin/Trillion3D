// A play starts from the same instant: the clock stands still while the pages arrive, and the loading is over when its counters have been quiet;
// the engine's frame time is read by one reader across the loading, one per segment, never one a frame, each frame's image matched by its number;
// a frame held empty paces the next at the clock's step; what a segment does between its frames
// lies in no frame's window; a frame keeps the engine's last sample with the device's idle before
// its image.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REFRESH_MS,
  createClock,
  runFrames,
  settleLoading,
  tickClock,
  type FrameRig,
} from './frames.ts'
import { createLoadingTracker } from './loadingTracker.ts'
import { PROGRAM_QUIET_IMAGES, type Programs } from './programWait.ts'
import { settlePrograms } from './warmUp.ts'
import { idleGpu } from './idleGpu.fixture.ts'

/** No program asked, none landed. */
const NONE = idleGpu().answers.programs

/** A rig whose world draws a quiet image at each frame — the k-th held empty on `heldOn[k]` when
 *  given, its metrics carrying `shown[k]` besides —, the calls its readers of the frame time
 *  heard, in order, and when each frame began. */
function quietRig(heldOn: (string | null)[] = [], shown: Record<string, unknown>[] = []) {
  const heard: string[] = []
  const began: number[] = []
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const metrics = { pageLoads: 1, textureTilesServed: 1, pagesLoading: 0 }
  const reader = {
    read: () => (heard.push('read'), null),
    flush: async () => void heard.push('flush'),
    close: () => void heard.push('close'),
  }
  const world = {
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => (heard.push('open'), reader) } },
  }
  const gpu = idleGpu()
  const browser = {
    frame: () => {
      began.push(performance.now())
      const k = began.length - 1
      const frame = { ...metrics, heldOn: heldOn[k] ?? null, ...shown[k] }
      listeners.forEach((listener) => listener({ metrics: frame }))
    },
  }
  return { rig: { browser, gpu, world } as unknown as FrameRig, heard, began }
}

test('a frozen clock gives the page the same time at every frame; a thawed one moves a refresh', () => {
  const clock = createClock()
  clock.frozen = true
  const start = clock.time
  for (let i = 0; i < 5; i++) tickClock(clock)
  assert.equal(clock.time, start)
  assert.equal(clock.frame, 5, 'the frames are still counted')
  clock.frozen = false
  tickClock(clock)
  assert.equal(clock.time, start + REFRESH_MS)
})

test('the loading is over once no page is in flight and the counters were quiet for the images asked', () => {
  const tracker = createLoadingTracker(3, NONE)
  const loads = (pageLoads: number, pagesLoading = 0) => ({
    pageLoads,
    textureTilesServed: 7,
    pagesLoading,
  })
  assert.deepEqual(
    [loads(1), loads(2), loads(2), loads(2), loads(3), loads(3), loads(3), loads(3)].map((m) =>
      tracker.push(m),
    ),
    [false, false, false, false, false, false, false, true],
  )
})

test('a page still in flight keeps the loading open, however still the counters', () => {
  const tracker = createLoadingTracker(2, NONE)
  const answers = [0, 0, 0, 2, 2, 2, 0, 0, 0].map((pagesLoading) =>
    tracker.push({ pageLoads: 5, textureTilesServed: 1, pagesLoading }),
  )
  assert.deepEqual(answers, [false, false, true, false, false, false, false, true, true])
})

test('a metric the engine does not report fails the bench by name, never reads as quiet', () => {
  const tracker = createLoadingTracker(1, NONE)
  assert.throws(
    () => tracker.push({ pageLoads: 1, textureTilesServed: 1 }),
    /BENCH_LOADING.*pagesLoading/,
  )
  assert.throws(
    () => tracker.push({ textureTilesServed: 1, pagesLoading: 0 }),
    /BENCH_LOADING.*pageLoads/,
  )
  assert.throws(() => tracker.push(null), /BENCH_LOADING/)
})

test('the loading keeps one reader of the frame time open across its frames, never one a frame', async () => {
  const { rig, heard } = quietRig()
  await settleLoading(rig, createClock(), 60_000)
  assert.deepEqual(heard, ['open', 'close'])
})

test('what a segment does between its frames runs before each frame’s window opens', async () => {
  const { rig } = quietRig()
  const order: string[] = []
  ;(rig.gpu.timer as unknown as { open: () => void }).open = () => void order.push('window')
  await runFrames({ ...rig, between: () => void order.push('between') }, createClock(), 2)
  assert.deepEqual(order, ['between', 'window', 'between', 'window'])
})

test('a segment reads its frame time once, after its samples landed', async () => {
  const { rig, heard } = quietRig()
  await runFrames(rig, createClock(), 3)
  assert.deepEqual(heard, ['open', 'flush', 'read', 'close'])
})

test('a frame held empty lets the next begin a clock step after its own start, as a browser calls frames; a drawn one waits for none', async () => {
  const { rig, began } = quietRig(['pipelines', null, null])
  const clock = createClock()
  // A step long beside a loaded machine's stalls: a drawn frame's turn stays far under half of it.
  clock.step = 400
  await runFrames(rig, clock, 3)
  const [held, drawn] = [began[1] - began[0], began[2] - began[1]]
  // A timer may fire a millisecond early: its clock counts whole milliseconds.
  assert.ok(held >= clock.step - 5, `the frame after a held one began ${held} ms after it`)
  assert.ok(drawn < clock.step / 2, `the frame after a drawn one began ${drawn} ms after it`)
})

test("a segment's frames take their images' numbers by number, a held frame inside it left out, never by position", async () => {
  const { rig } = quietRig()
  // Image 1, a frame held on an answer the world shows nothing of (its row bears image 2's number),
  // images 2 and 3: the reader's window holds every row but the last.
  const shown: (Record<string, unknown> | null)[] = [
    { frame: 1, frameVerdict: 'drawn' },
    null,
    { frame: 2, frameVerdict: 'drawn' },
    { frame: 3, frameVerdict: 'drawn' },
  ]
  const images = [
    { frame: 1, verdict: 'drawn', cpuMs: 1, gpuMs: 6 },
    { frame: 2, verdict: 'heldOnAnswer', cpuMs: 0.4, gpuMs: null },
    { frame: 2, verdict: 'drawn', cpuMs: 1.2, gpuMs: 7 },
  ]
  const world = rig.world as unknown as {
    onFrame: (listener: (frame: { metrics: unknown }) => void) => () => void
    diagnostic: unknown
  }
  const listeners = new Set<(frame: { metrics: unknown }) => void>()
  world.onFrame = (listener) => (listeners.add(listener), () => listeners.delete(listener))
  const reader = { read: () => ({ images }), flush: async () => {}, close() {} }
  world.diagnostic = { time: { open: async () => reader } }
  let k = 0
  ;(rig.browser as unknown as { frame: () => void }).frame = () => {
    const metrics = shown[k++]
    if (metrics) listeners.forEach((listener) => listener({ metrics }))
  }
  const records = await runFrames(rig, createClock(), 4)
  assert.deepEqual(
    records.map(({ engineCpuMs, engineGpuMs }) => [engineCpuMs, engineGpuMs]),
    [
      [1, 6],
      [null, null],
      [1.2, 7],
      [null, null],
    ],
  )
})

test("a frame keeps the engine's last sample with the device's idle the engine published beside it, `null` where it published none", async () => {
  const timings = (frame: number) => ({ frame, totalMs: 4, passes: [] })
  const { rig } = quietRig(
    [],
    [
      // The first of a pair: no image before it timed whole.
      { gpuPassMs: timings(12), gpuIdleMs: null },
      { gpuPassMs: timings(13), gpuIdleMs: 0.4 },
      // A device without `timestamp-query`: no sample.
      { gpuPassMs: null, gpuIdleMs: null },
    ],
  )
  const records = await runFrames(rig, createClock(), 3)
  assert.deepEqual(
    records.map(({ sample }) => sample && [sample.frame, sample.idleMs]),
    [[12, null], [13, 0.4], null],
  )
})

/** A quiet rig whose programs `at` describes at its k-th image: those in flight, those landed. */
function compilingRig(at: (image: number) => { flying: string[]; landed: number }) {
  const { rig, heard, began } = quietRig()
  const programs: Programs = {
    flying: () => at(began.length).flying,
    landed: () => at(began.length).landed,
  }
  Object.assign(rig.gpu.answers, { programs })
  return { rig, heard, began }
}

test('quiet pages with a program in flight do not end the loading: the object it draws is not in yet (#1710)', async () => {
  const { rig, began } = compilingRig((image) =>
    image < 100 ? { flying: ['water'], landed: 0 } : { flying: [], landed: 1 },
  )
  await settleLoading(rig, createClock(), 60_000)
  assert.equal(began.length, 100 + PROGRAM_QUIET_IMAGES, 'a few quiet images after it landed')
})

test('a program asked by the one that landed holds the loading too', async () => {
  const { rig, began } = compilingRig((image) => {
    if (image < 70) return { flying: ['raster'], landed: 0 }
    if (image < 75) return { flying: [], landed: 1 }
    return image < 120 ? { flying: ['class'], landed: 1 } : { flying: [], landed: 2 }
  })
  await settleLoading(rig, createClock(), 60_000)
  assert.equal(began.length, 120 + PROGRAM_QUIET_IMAGES)
})

test('programs landed while the pages settle cost the loading no image', async () => {
  const calm = quietRig()
  await settleLoading(calm.rig, createClock(), 60_000)
  const { rig, began } = compilingRig((image) =>
    image < 30 ? { flying: ['water'], landed: 0 } : { flying: [], landed: 1 },
  )
  await settleLoading(rig, createClock(), 60_000)
  assert.equal(calm.began.length, 61)
  assert.equal(began.length, calm.began.length)
})

test('a program that never lands fails the loading by its name, its reader closed', async () => {
  const { rig, heard } = compilingRig(() => ({ flying: ['resolve water'], landed: 3 }))
  await assert.rejects(
    settleLoading(rig, createClock(), 30),
    /BENCH_PROGRAMS: .*none landed for 0\.03 s: 1 \(resolve water\)/,
  )
  assert.deepEqual(heard, ['open', 'close'])
})

test('programs a setting asks mid-play are waited for; a play with none in flight draws no frame more', async () => {
  const calm = quietRig()
  await settlePrograms(calm.rig, createClock(), 60_000)
  assert.equal(calm.began.length, 0)
  const { rig, began } = compilingRig((image) =>
    image < 5 ? { flying: ['class'], landed: 0 } : { flying: [], landed: 1 },
  )
  await settlePrograms(rig, createClock(), 60_000)
  assert.equal(began.length, 5 + PROGRAM_QUIET_IMAGES)
})
