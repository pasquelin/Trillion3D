// The stats module reads the engine's frame time (`world.diagnostic.time`), never a collector of
// its own: its rate, frame, CPU, GPU, wait and saving are the instrument's window, one statistic.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { collectStats, type StatsSource } from './collect.ts'
import { collectorOver, instrumentedWorld, opening, whyImage, whyWindow } from './stats.fixture.ts'
import { fileStats } from './filed.ts'
import { timeReader } from './timeReader.ts'
import { HZ120 } from '../../frame/scale/scaleFit.fixture.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type {
  TimeHandle,
  TimeOptions,
  TimeWindow,
} from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

const stat = (mean: number, p50 = mean) => ({ n: 3, mean, p50, p95: p50, max: p50, boundMs: 0.1 })

/** The boss's window as the instrument reads it: 45 i/s, a 24.56 ms median, CPU 2.45, GPU 16.93. */
const WINDOW: TimeWindow = {
  frames: { from: 0, to: 2 },
  quantumNs: 100_000,
  cpuClockMs: 0.1,
  refreshMs: HZ120,
  frame: {
    intervalMs: stat(22.2, 24.56),
    rate: 45,
    shown: 45,
    shownRate: 45,
    cpuMs: stat(2.45),
    held: 0,
    refreshes: 3,
    bound: 'gpu',
    waitMs: 7.63,
    toNextRefreshMs: 0.26,
    rateAtNextRefresh: 60,
    shares: [
      { refreshes: 2, share: 1 / 3 },
      { refreshes: 3, share: 2 / 3 },
    ],
    stutters: 0,
  },
  images: [],
  cpu: { encode: stat(1.2) },
  gpu: {
    frame: stat(16.93),
    outside: null,
    idleAtMost: stat(0.4),
    stages: {
      geometry: { ...stat(16.93), passes: { 'Trillion3D visibility': stat(16.93) } },
    },
    views: {},
    sampledFrames: 3,
    droppedSamples: 0,
  },
}

test('the stats report reads the frame time of the engine, its rate beside its mean frame', async (t) => {
  // The reader opens at the first report and is read a second later.
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const asked: (TimeOptions | undefined)[] = []
  let hook: ((frame: { metrics: FrameMetrics }) => void) | undefined
  const handle: TimeHandle = { read: () => WINDOW, flush: async () => {}, close() {} }
  const world: StatsSource = {
    onFrame(added) {
      hook = added
      return () => {}
    },
    diagnostic: {
      time: {
        open: async (options) => {
          asked.push(options)
          return handle
        },
      },
    },
  }
  // The frame is filed from the module's start, before the collector (the panel's code) arrives.
  const parts = statsParts(undefined)
  const filed = fileStats(world, parts)
  hook!({ metrics: { rafIntervalMs: 25, cpuFrameMs: 9, frameHeld: false } as FrameMetrics })
  const collector = collectStats(filed, parts)
  collector.report()
  await turns(1)
  now = 1000
  const { summary, sections } = collector.report()!
  collector.stop()
  filed.stop()
  assert.equal(asked.length, 1, 'one reader of the engine')
  assert.equal(summary.fps, 45)
  assert.equal(summary.frameMs, 22.2, 'the mean interval: the rate inverted')
  assert.equal(summary.frameP50Ms, 24.56, 'the median, said apart')
  assert.equal(summary.cpuMs, 2.45, "the instrument's, not the frame hook's 9 ms")
  assert.equal(summary.gpuMs, 16.93)
  assert.equal(summary.waitMs, 7.63)
  assert.equal(summary.toNextRefreshMs, 0.26)
  assert.equal(summary.rateAtNextRefresh, 60)
  assert.equal(summary.refreshesPerImage, 3)
  assert.equal(summary.gpuIdleMs, 0.4)
  assert.equal(summary.details.bound, 'gpu', "the frame's own bound: the saving's processor")
  const gpu = sections.find((section) => section.id === 'gpu')!
  assert.equal(gpu.rows[0].key, 'gpu.geometry')
  assert.equal(gpu.rows[0].value, 16.93)
  const cpu = sections.find((section) => section.id === 'cpu')!
  const encode = cpu.rows.find((row) => row.key === 'cpu.encode')!
  assert.deepEqual(
    [encode.value, encode.max],
    [1.2, 1.2],
    "a GPU row's statistic, its highest kept",
  )
})

test('a panel no report asks for closes its reader of the engine, the next report opens it again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const closed: number[] = []
  let opened = 0
  const world: StatsSource = {
    onFrame: () => () => {},
    diagnostic: {
      time: {
        open: async () => {
          const id = ++opened
          return { read: () => WINDOW, flush: async () => {}, close: () => void closed.push(id) }
        },
      },
    },
  }
  const reader = timeReader(world)
  reader.keepOpen(0)
  await turns(1)
  t.mock.timers.tick(3000)
  assert.deepEqual(closed, [1], 'hidden: closed once idle')
  reader.keepOpen(5000)
  await turns(1)
  reader.stop()
  assert.deepEqual(closed, [1, 2], 'opened again by the next report, and closed by the stop')
})

/** The windows of the minute and the history's points `collector` holds: time, why, points. */
const keptOf = (collector: ReturnType<typeof collectorOver>['collector']) => [
  collector.kept().time.length,
  collector.kept().why.length,
  collector.history().points().length,
]

/** A collector over a world whose why window holds one image, read once a second ago and once now:
 *  one window of each kind kept, one point; `clock.now` moves the mocked time. */
async function readSecond(t: TestContext) {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const instrumented = instrumentedWorld()
  instrumented.windows.why = whyWindow([whyImage(4)])
  const { collector, stop } = collectorOver(instrumented.world, instrumented.frame)
  collector.report(true, 'why')
  await opening()
  clock.now += 1000
  collector.report(true, 'why')
  assert.deepEqual(keptOf(collector), [1, 1, 1])
  return { clock, collector, stop, ...instrumented }
}

test('a pause is never kept as one second: the windows read across it are left out of the minute and the history', async (t) => {
  const { clock, collector, stop, counted } = await readSecond(t)
  collector.ask.paused = true
  clock.now += 30_000
  collector.report(true, 'why')
  collector.ask.paused = false
  collector.refresh()
  clock.now += 250
  collector.report(true, 'why')
  assert.deepEqual([counted.timeReads, counted.whyReads], [2, 2], 'read across the pause')
  assert.deepEqual(keptOf(collector), [1, 1, 1], 'neither window kept, no point of 30 s')
  clock.now += 1000
  collector.report(true, 'why')
  assert.deepEqual(keptOf(collector), [2, 2, 2], 'the next second is one')
  stop()
})

test("a why window read across a session's opening is left out of the minute and the history, as of the tab's tally", async (t) => {
  const { clock, collector, stop, windows, view } = await readSecond(t)
  view.sessions = 2
  windows.why = {
    ...whyWindow([whyImage(0)]),
    counts: { main: { ...windows.why!.counts.main!, causes: { lightMoved: 1 } } },
  }
  clock.now += 250
  collector.report(true, 'why')
  windows.why = null
  assert.deepEqual(keptOf(collector), [1, 1, 1], 'the window across the opening kept nowhere')
  assert.deepEqual(collector.report(true, 'why')?.strip, [], "nor in the strip: the tab's tally")
  clock.now += 750
  collector.report(true, 'why')
  assert.deepEqual(keptOf(collector), [2, 1, 2])
  assert.deepEqual(
    collector.history().points().at(-1)?.causes,
    [],
    'its causes marked on no second',
  )
  stop()
})

test("the header's rate of a world that stopped drawing is its last image shown's, filed before the panel: the held frame after it shows none", () => {
  // Mutant: the collector replays the last frame filed — a settled world's is the held one after
  // its image (`frameHeld`, `still`), which shows none, and the header reads a dash.
  const { world, frame } = instrumentedWorld()
  const parts = statsParts(undefined)
  const filed = fileStats(world, parts)
  frame(false, { frameVerdict: 'drawn', rafIntervalMs: 20 })
  frame(true, { frameVerdict: 'still', rafIntervalMs: 20 })
  const collector = collectStats(filed, parts)
  assert.equal(collector.shownRate(), 50, 'one image shown 20 ms after the one before')
  collector.stop()
  filed.stop()
})
