// A play starts from the same instant: the clock stands still while the pages arrive, and the loading is over when its counters have been quiet;
// the engine's frame time is read by one reader across the loading, one per segment, never one a frame, each frame's image matched by its number.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REFRESH_MS,
  createClock,
  createLoadingTracker,
  runFrames,
  settleLoading,
  tickClock,
  type FrameRig,
} from './frames.ts'

/** A rig whose world draws a quiet image at each frame, and the calls its readers of the frame
 *  time heard, in order. */
function quietRig() {
  const heard: string[] = []
  const listeners = new Set<(frame: { metrics: Record<string, number> }) => void>()
  const metrics = { pageLoads: 1, textureTilesServed: 1, pagesLoading: 0 }
  const reader = {
    read: () => (heard.push('read'), null),
    flush: async () => void heard.push('flush'),
    close: () => void heard.push('close'),
  }
  const world = {
    onFrame: (listener: (frame: { metrics: Record<string, number> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => (heard.push('open'), reader) } },
  }
  const gpu = {
    held: { device: { queue: { onSubmittedWorkDone: async () => {} } } },
    counts: {},
    take: () => ({}),
    takeAsked: () => [],
    timer: { open() {}, close: async () => null },
  }
  const browser = { frame: () => listeners.forEach((listener) => listener({ metrics })) }
  return { rig: { browser, gpu, world } as unknown as FrameRig, heard }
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
  const tracker = createLoadingTracker(3)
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
  const tracker = createLoadingTracker(2)
  const answers = [0, 0, 0, 2, 2, 2, 0, 0, 0].map((pagesLoading) =>
    tracker.push({ pageLoads: 5, textureTilesServed: 1, pagesLoading }),
  )
  assert.deepEqual(answers, [false, false, true, false, false, false, false, true, true])
})

test('a metric the engine does not report fails the bench by name, never reads as quiet', () => {
  const tracker = createLoadingTracker(1)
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

test('a segment reads its frame time once, after its samples landed', async () => {
  const { rig, heard } = quietRig()
  await runFrames(rig, createClock(), 3)
  assert.deepEqual(heard, ['open', 'flush', 'read', 'close'])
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
