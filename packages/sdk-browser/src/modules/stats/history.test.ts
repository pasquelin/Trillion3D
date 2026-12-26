// The instruments' history: a point a time window, the causes the why windows of that second
// named, each time row's value a second in its own ring (a stage, a stage's pass family, the
// untimed rest, the views, a CPU stage and the rest) — the report's own, so a table's Avg and its
// trend are one figure —, a row first read late with no value before it; five minutes kept, the
// oldest let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeWindow } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import { seriesKey, statsReport } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { WhyWindow } from '../../diagnostic/why/types.ts'
import { frameHistory, HISTORY_SECONDS, type HistorySpan } from './history.ts'

const stat = (mean: number) => ({ n: 4, mean, p50: mean, p95: mean, max: mean * 2, boundMs: 0.1 })

/** A time window whose geometry takes `ms`, of two numbered passes of one family, and a lighting
 *  stage once `lit`; read with every stage, pass and CPU stage it holds shown. */
function window(ms: number, lit = false, more: object = {}): HistorySpan {
  const time = {
    frame: { intervalMs: stat(16.7), cpuMs: stat(2), stutters: ms > 10 ? 1 : 0 },
    cpu: { encode: stat(0.5) },
    gpu: {
      frame: stat(ms),
      outside: null,
      views: {},
      stages: {
        geometry: {
          ...stat(ms),
          passes: { 'Trillion3D raster 0': stat(ms / 2), 'Trillion3D raster 1': stat(ms / 2) },
        },
        ...(lit && { lighting: { ...stat(1), passes: {} } }),
      },
      ...more,
    },
  } as unknown as TimeWindow
  const stages = Object.entries(time.gpu.stages)
  return {
    time,
    gpu: time.gpu,
    cpuStages: [...Object.keys(time.cpu), 'diagnostic'].map(
      (stage) => [`cpu.${stage}`, stage] as const,
    ),
    gpuStages: stages.map(([stage]) => stage),
    gpuPassesSeen: Object.fromEntries(
      stages.map(([stage, { passes }]) => [stage, Object.keys(passes)]),
    ),
  }
}

test("a point a second, the causes named in it, each row's means in its own ring", () => {
  const history = frameHistory()
  history.push(window(4), 1000)
  history.note({ counts: { main: { causes: { viewMoved: 1 } } } } as unknown as WhyWindow)
  history.push(window(12, true), 2000)
  const points = history.points()
  assert.deepEqual(
    points.map(({ at, gpuMs, gpuMaxMs, stutters, causes }) => [
      at,
      gpuMs,
      gpuMaxMs,
      stutters,
      causes,
    ]),
    [
      [1000, 4, 8, 0, []],
      [2000, 12, 24, 1, ['viewMoved']],
    ],
  )
  assert.deepEqual(history.series('gpu.geometry', 60), [4, 12])
  assert.deepEqual(history.series('gpu.geometry/Trillion3D raster', 60), [4, 12], 'a family summed')
  assert.deepEqual(history.series('cpu.encode', 1), [0.5], 'the last n alone')
  const lit = history.series('gpu.lighting', 60)
  assert.ok(Number.isNaN(lit[0]) && lit[1] === 1, 'a row read late has no mean before it')
  assert.deepEqual(history.series('gpu.never', 60), [])
  history.clear()
  assert.deepEqual([history.points().length, history.series('gpu.geometry', 60)], [0, []])
})

test('five minutes are kept, the oldest second let go', () => {
  const history = frameHistory()
  for (let s = 0; s <= HISTORY_SECONDS; s++) history.push(window(s), s * 1000)
  assert.equal(history.points().length, HISTORY_SECONDS)
  assert.equal(history.points()[0].at, 1000)
  const series = history.series('gpu.geometry', HISTORY_SECONDS)
  assert.deepEqual([series[0], series.at(-1)], [1, HISTORY_SECONDS])
})

test('the points are made once a second: the same list till the next point; the version moves at each point and clear', () => {
  const history = frameHistory()
  const start = history.version()
  history.push(window(4), 1000)
  const points = history.points()
  assert.equal(history.points(), points, 'read again, not made again')
  assert.equal(history.version(), start + 1)
  history.note({ counts: { main: { causes: { lightMoved: 1 } } } } as unknown as WhyWindow)
  history.push(window(5), 2000)
  assert.notEqual(history.points(), points)
  assert.deepEqual(
    history.points().map(({ causes }) => causes),
    [[], ['lightMoved']],
    'a cause marks its own second alone',
  )
  history.clear()
  assert.equal(history.version(), start + 3)
})

test("a table's Avg and its trend are one figure: every time row of the report, its value the history's", () => {
  // The work outside the images, the views beside the main one: an untimed rest and a views row.
  const span = window(12, true, {
    outside: stat(1),
    views: { 'pageView 0': stat(2), 'planarReflection 0': stat(1) },
  })
  const report = statsReport(
    {
      ...span,
      ...{ last: {} as FrameMetrics, world: { index: 0, count: 1 }, page: null, profile: [] },
      ...{
        sceneTriangles: null,
        camera: null,
        held: false,
        gpuLast: false,
        why: null,
        strip: null,
      },
    },
    statsParts(undefined),
  )
  const history = frameHistory()
  history.push(span, 1000)
  const figures = new Map<string, number | null>()
  for (const section of report.sections.filter(({ id }) => id === 'gpu' || id === 'cpu'))
    for (const row of section.rows) {
      figures.set(row.key, row.value)
      for (const child of row.children ?? [])
        figures.set(seriesKey(child.key, row.key), child.value)
    }
  for (const key of ['gpu.untimed', 'gpu.views', 'gpu.views/pageView 0', 'cpu.rest'])
    assert.equal(typeof figures.get(key), 'number', `${key}: a figure of its own`)
  for (const [key, value] of figures)
    assert.deepEqual(history.series(key, 1), value === null ? [] : [value], key)
})
