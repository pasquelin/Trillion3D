import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BenchReport } from '../report/merge.ts'
import { lawTable, pointRow } from './lawTable.ts'
import { lawOf } from './points.ts'

/** A merged report with what a law reads: its measured segment, counters and CPU steps. */
const report = (gpu: number, pass: number, triangles: number) =>
  ({
    readySeconds: { median: 3 },
    segments: [
      { measured: false, benchPasses: [], passes: { passes: [] } },
      {
        measured: true,
        gpuMs: { median: gpu },
        engineCpuMs: { median: 1.5 },
        engineGpuMs: { median: 4.5 },
        cpuMs: { median: 4 },
        benchPasses: [
          { name: 'temporal antialiasing', median: pass },
          { name: 'HiZ', median: 0.001 },
        ],
        passes: { passes: [{ name: 'temporal antialiasing', median: pass + 1 }] },
      },
    ],
    engine: { selectedTriangles: triangles, clusters: 10, worldGraphReadBytes: 5 * triangles },
    cpuSteps: { frames: 9, steps: { worldMs: { p50: 0.2 }, gateMs: { p50: Number.NaN } } },
  }) as unknown as BenchReport

test('a point reads its measured segment, its passes, its counters and its CPU steps', () => {
  const row = pointRow(1000, report(5, 3, 1e6))
  assert.equal(row.gpuMs, 5)
  assert.equal(row.engineCpuMs, 1.5)
  assert.equal(row.passes['temporal antialiasing'], 3)
  assert.equal(row.counters.selectedTriangles, 1e6)
  assert.equal(row.counters.drawnTriangles, null, 'a counter the frame lacks')
  assert.equal(row.steps.worldMs, 0.2)
  assert.equal(row.steps.gateMs, null, 'an unmeasured bound')
  assert.equal(row.engineGpuMs, 4.5)
})

test('a law of world graphs reads their bytes and lays the cooked weight beside them', () => {
  const rows = [1e3, 1e4].map((n) =>
    pointRow(n, report(5, 3, n), { 'actor table bytes': 2 * n, 'most clusters in a cell': 128 }),
  )
  const text = lawTable(lawOf('world-hlod'), rows)
  assert.match(text, /\| worldGraphReadBytes \| 5000 \| 50000 \| 1\.00 \| O\(N\) \|/)
  assert.match(text, /\| worldGraphBytes \| — \| — \|/, 'a counter the frame lacks')
  assert.match(text, /\| actor table bytes \| 2000 \| 20000 \| 1\.00 \| O\(N\) \|/)
  assert.match(text, /\| most clusters in a cell \| 128 \| 128 \| 0\.00 \| O\(1\) \|/)
  assert.doesNotMatch(lawTable(lawOf('world'), [pointRow(1, report(5, 3, 1))]), /actor table/)
})

test('without the bench’s timer, a point reads the engine’s own per pass', () => {
  const r = report(5, 3, 1e6)
  const measured = r.segments[1] as unknown as { benchPasses: unknown[] }
  measured.benchPasses = []
  assert.equal(pointRow(1000, r).passes['temporal antialiasing'], 4)
})

test('the table puts the points across, a column per row, with its exponent and law', () => {
  const law = lawOf('world')
  const rows = [1e3, 1e4, 1e5].map((n) => pointRow(n, report(5, 3, n * 10)))
  const text = lawTable(law, rows)
  assert.match(text, /## Law: world — should be O\(1\) in N/)
  assert.match(text, /\| GPU ms \| 5\.00 \| 5\.00 \| 5\.00 \| 0\.00 \| O\(1\) \|/)
  assert.match(text, /\| selectedTriangles \| 10000 \| 100000 \| 1000000 \| 1\.00 \| O\(N\) \|/)
  assert.match(text, /temporal antialiasing/)
  assert.doesNotMatch(text, /\| HiZ \|/, 'a pass under the floor of every point is left out')
})

test("a table whose points read their passes on two timers marks the engine's and fits no pass law", () => {
  const law = lawOf('world')
  const rows = [1e3, 1e4, 1e5].map((n) => pointRow(n, report(5, n / 1e3, n * 10)))
  assert.deepEqual(
    rows.map((row) => row.passSource),
    ['bench', 'bench', 'bench'],
  )
  const engineOnly = report(5, 100, 1e6)
  ;(engineOnly.segments[1] as unknown as { benchPasses: unknown[] }).benchPasses = []
  rows[2] = pointRow(1e5, engineOnly)
  assert.equal(rows[2]!.passSource, 'engine', 'no frame read whole on the bench’s timer')
  // A pass of the bench's timer alone: a real zero at the second point, unnamed at the engine's.
  rows[0]!.passes.HiZ = 1
  rows[1]!.passes.HiZ = 0
  const text = lawTable(law, rows)
  assert.match(text, /The passes at objects N = 100000 are the engine's own timer's/)
  assert.match(
    text,
    /\| temporal antialiasing \| 1\.00 \| 10\.00 \| 101 \(engine\) \| — \|/,
    'the engine’s cell marked, no exponent fitted across two timers',
  )
  assert.match(
    text,
    /\| GPU ms \| 5\.00 \| 5\.00 \| 5\.00 \| 0\.00 \| O\(1\) \|/,
    'the frame’s row fits',
  )
  assert.match(
    text,
    /\| HiZ \| 1\.00 \| 0\.00 \| — \(engine\) \| — \|/,
    'a pass the engine’s timer did not name: none, not a zero; a real zero shown',
  )
  assert.doesNotMatch(lawTable(law, rows.slice(0, 2)), /engine's own timer/, 'one timer: no note')
})
