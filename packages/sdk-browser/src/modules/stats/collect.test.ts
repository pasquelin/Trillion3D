// The stats module reads the engine's frame time (`world.diagnostic.time`), never a collector of
// its own: its rate, frame, CPU, GPU, wait and saving are the instrument's window, one statistic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectStats, type StatsSource } from './collect.ts'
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
  await new Promise(setImmediate)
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
  assert.equal(summary.bottleneck, 'gpu_bound', "the frame's own bound: the saving's processor")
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
  await new Promise(setImmediate)
  t.mock.timers.tick(3000)
  assert.deepEqual(closed, [1], 'hidden: closed once idle')
  reader.keepOpen(5000)
  await new Promise(setImmediate)
  reader.stop()
  assert.deepEqual(closed, [1, 2], 'opened again by the next report, and closed by the stop')
})
