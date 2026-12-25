// The stats report's GPU and CPU sections: the pipeline's order (a reader sorts as it wishes), a
// time within its bound of 0 greyed, the views beside the main one listed after the remainder, a
// row's detail its precision alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { statsReport, type StatsWindow } from './report.ts'
import { statsParts } from './descriptor.ts'
import type { FrameMetrics } from '../../contracts/metrics.ts'
import type { TimeWindow } from '../../diagnostic/frameTime.ts'

const time = (mean: number, boundMs = 0.1) => ({
  n: 6,
  mean,
  p50: mean,
  p95: mean,
  max: mean,
  boundMs,
})

/** The GPU's three stages, in the pipeline's order: a short one before two longer. */
const gpu: TimeWindow['gpu'] = {
  frame: time(6),
  outside: null,
  idleAtMost: null,
  stages: {
    selection: { ...time(0.05), passes: { 'Trillion3D DAG selection': time(0.05) } },
    geometry: { ...time(2), passes: { 'Trillion3D visibility primary': time(2) } },
    lighting: { ...time(3.9), passes: { 'Trillion3D sun light': time(3.9) } },
  },
  views: { 'planarReflection 0': time(1.2), 'skyFace 2': time(0.4) },
  sampledFrames: 6,
  droppedSamples: 0,
}

/** A window of those stages and two CPU stages, the instrument's own last. */
const span = (): StatsWindow => ({
  time: {
    frames: { from: 0, to: 5 },
    quantumNs: 100_000,
    cpuClockMs: 0.1,
    refreshMs: 1000 / 60,
    frame: {
      intervalMs: time(16.7),
      rate: 60,
      shown: 60,
      shownRate: 60,
      cpuMs: time(2),
      held: 0,
      refreshes: 1,
      bound: 'pacing',
      waitMs: 10.7,
      toNextRefreshMs: null,
      rateAtNextRefresh: null,
      shares: [{ refreshes: 1, share: 1 }],
      stutters: 0,
    },
    images: [],
    cpu: { encode: time(0.3), submit: time(1.1), diagnostic: time(0.5) },
    gpu,
  },
  gpu,
  cpuStages: [
    ['cpu.encode', 'encode'],
    ['cpu.submit', 'submit'],
    ['cpu.diagnostic', 'diagnostic'],
  ],
  gpuStages: ['selection', 'geometry', 'lighting'],
  gpuPassesSeen: {
    selection: ['Trillion3D DAG selection'],
    geometry: ['Trillion3D visibility primary'],
    lighting: ['Trillion3D sun light'],
  },
  last: {} as FrameMetrics,
  world: { index: 0, count: 1 },
  page: null,
  profile: [],
  sceneTriangles: null,
  camera: null,
  held: false,
  gpuLast: false,
  why: null,
  strip: null,
})

const sectionOf = (id: string) =>
  statsReport(span(), statsParts(undefined)).sections.find((section) => section.id === id)!

test('the GPU rows keep the pipeline order, a time within its bound greyed, the views beside listed last', () => {
  const gpuRows = sectionOf('gpu').rows
  assert.deepEqual(
    gpuRows.map((row) => [row.key, row.faint ?? false]),
    [
      ['gpu.selection', true],
      ['gpu.geometry', false],
      ['gpu.lighting', false],
      ['gpu.untimed', false],
      ['gpu.views', false],
    ],
  )
  const { n, p50, p95, boundMs } = gpuRows[0].detail!
  assert.deepEqual(
    { n, p50, p95, boundMs },
    { n: 6, p50: 0.05, p95: 0.05, boundMs: 0.1 },
    'its precision, for its hint',
  )
  const views = gpuRows.at(-1)!
  assert.ok(Math.abs(views.value! - 1.6) < 1e-9, "each view's mean, summed")
  assert.ok(Math.abs(views.detail!.boundMs - 0.2) < 1e-9, 'and their bounds')
  assert.equal(views.share, null, 'outside the sum')
  assert.deepEqual(
    views.children!.map((row) => row.key),
    ['planarReflection 0', 'skyFace 2'],
  )
  const untimed = gpuRows.find((row) => row.key === 'gpu.untimed')!
  assert.ok(Math.abs(untimed.value! - 0.05) < 1e-9, 'the remainder leaves the views out')
})

test('the CPU rows keep the engine order, the instrument last, then the rest', () => {
  assert.deepEqual(
    sectionOf('cpu').rows.map((row) => row.key),
    ['cpu.encode', 'cpu.submit', 'cpu.diagnostic', 'cpu.rest'],
  )
})

test("a row's detail holds its precision alone: never a stage's passes nor a group's tally", () => {
  const raster = { 'Trillion3D raster 0': time(1), 'Trillion3D raster 1': time(1) }
  const window = span()
  const stages = { ...gpu.stages, geometry: { ...time(2), passes: raster } }
  const report = statsReport(
    {
      ...window,
      gpu: { ...gpu, stages },
      gpuPassesSeen: { ...window.gpuPassesSeen, geometry: Object.keys(raster) },
    },
    statsParts(undefined),
  )
  const rows = report.sections.find((section) => section.id === 'gpu')!.rows
  const row = (key: string) => rows.find((one) => one.key === key)!
  assert.deepEqual(row('gpu.geometry').detail, { n: 6, p50: 2, p95: 2, boundMs: 0.1 }, 'a stage')
  assert.deepEqual(
    row('gpu.geometry').children!.map(({ key, count, detail }) => [key, count, detail]),
    [['Trillion3D raster', 2, { boundMs: 0.2 }]],
    'a group of two passes: their bounds summed, nothing of its tally',
  )
  assert.deepEqual(
    row('gpu.lighting').children![0].detail,
    { n: 6, p50: 3.9, p95: 3.9, boundMs: 0.1 },
    'a group of one pass: that pass',
  )
  assert.doesNotMatch(
    JSON.stringify(report),
    /"(?:passes|seen|only)"/,
    'the report saved holds none',
  )
})

test('a window of withheld images alone: no rate shown, the costs kept, nothing said of the screen', () => {
  const window = span()
  const frame = { ...window.time!.frame, shown: 0, shownRate: null }
  const { summary } = statsReport(
    { ...window, time: { ...window.time!, frame } },
    statsParts(undefined),
  )
  assert.deepEqual([summary.fps, summary.shownMs, summary.withheld], [null, null, true])
  assert.deepEqual([summary.frameMs, summary.cpuMs], [16.7, 2], 'what computing an image costs')
  assert.deepEqual(
    [summary.refreshesPerImage, summary.cadence, summary.details.bound],
    [null, [], null],
    'no image stayed on screen, the display bounded none',
  )
  const shown = statsReport(span(), statsParts(undefined)).summary
  assert.deepEqual([shown.fps, shown.withheld, shown.details.bound], [60, false, 'pacing'])
})

test("the summary carries the window's camera pose whole, for a page to set it back", () => {
  const camera = { position: [1.234, 4.5, -7], rotation: [0.1, -1.5, 0], order: 'XYZ' } as const
  assert.deepEqual(statsReport({ ...span(), camera }, statsParts(undefined)).summary.camera, camera)
  assert.equal(statsReport(span(), statsParts(undefined)).summary.camera, null, 'no camera, none')
})
