// A law's measured curve as a table: per point, the frame's GPU and CPU time, the passes that
// weigh, the engine's counters that say what was drawn, and per column the exponent it grows with.
// Pure: reads the bench's merged reports (`../report/merge.ts`).
import type { BenchReport } from '../report/merge.ts'
import { table } from '../../core/table.ts'
import { exponentOf, lawName } from './fit.ts'
import type { Law } from './points.ts'

/** The engine counters a law reads off a point's last frame. */
const COUNTERS = [
  'selectedTriangles',
  'drawnTriangles',
  'clusters',
  'residentPages',
  'shadowPagedMapPagesRequested',
  'gpuAllocatedBytes',
  'worldGraphBytes',
  'worldGraphReadBytes',
] as const

/** One point's numbers: the measured segment's medians, the counters, and `graph`, what its cooked
 *  world graph weighs (`graphWeight.ts`). */
export function pointRow(x: number, report: BenchReport, graph: Record<string, number> = {}) {
  const segment = report.segments.find((s) => s.measured)!
  // The bench's timer — which reads the passes the engine times itself from the engine's own
  // timestamps (`../passes/passTimer.ts`) —, or the engine's own where the bench's read no frame of
  // the segment whole (`BENCH_PASS_TIMER=off`, or every frame `engine` or `half`):
  // the point says which (`passSource`), and a table of points read on both says so (`lawTable`).
  const bench = segment.benchPasses.length > 0
  const timed = bench ? segment.benchPasses : segment.passes.passes
  const passes = Object.fromEntries(timed.map((pass) => [pass.name, pass.median]))
  const engine = report.engine as Record<string, number | null | undefined>
  const counters = Object.fromEntries(COUNTERS.map((key) => [key, engine[key] ?? null]))
  // The engine's CPU bounds over the profiled play (`world.cpuSteps()`), each at its median.
  const profiled = report.cpuSteps as { steps?: Record<string, { p50: number }> } | null
  const steps = Object.fromEntries(
    Object.entries(profiled?.steps ?? {}).map(([name, step]) => [
      name,
      Number.isFinite(step.p50) ? step.p50 : null,
    ]),
  )
  return {
    x,
    gpuMs: segment.gpuMs?.median ?? null,
    engineGpuMs: segment.engineGpuMs?.median ?? null,
    engineCpuMs: segment.engineCpuMs?.median ?? null,
    mainThreadMs: segment.cpuMs?.median ?? null,
    readySeconds: report.readySeconds?.median ?? null,
    passSource: bench ? ('bench' as const) : ('engine' as const),
    passes,
    counters,
    steps,
    graph,
  }
}
export type PointRow = ReturnType<typeof pointRow>

const cell = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : value >= 100 ? value.toFixed(0) : value.toFixed(2)

/** The columns worth a line: the frame's, every pass above `minMs` at any point (marked `pass`),
 *  the counters, the cooked graph's weight. A pass a point's timer did not name reads none there (`—`), never a zero: the
 *  bench's and the engine's name passes apart. */
function columns(rows: readonly PointRow[], minMs: number) {
  const passes = [...new Set(rows.flatMap((row) => Object.keys(row.passes)))].filter((name) =>
    rows.some((row) => (row.passes[name] ?? 0) >= minMs),
  )
  const steps = [...new Set(rows.flatMap((row) => Object.keys(row.steps)))].filter((name) =>
    rows.some((row) => (row.steps[name] ?? 0) >= minMs),
  )
  const graph = [...new Set(rows.flatMap((row) => Object.keys(row.graph)))]
  return [
    ['GPU ms', (row: PointRow) => row.gpuMs],
    ['engine GPU ms', (row: PointRow) => row.engineGpuMs],
    ['engine CPU ms', (row: PointRow) => row.engineCpuMs],
    ['main thread ms', (row: PointRow) => row.mainThreadMs],
    ['ready s', (row: PointRow) => row.readySeconds],
    ...passes.map((name) => [name, (row: PointRow) => row.passes[name], true]),
    ...steps.map((name) => [`cpu ${name}`, (row: PointRow) => row.steps[name]]),
    ...COUNTERS.map((key) => [key, (row: PointRow) => row.counters[key]]),
    ...graph.map((name) => [name, (row: PointRow) => row.graph[name]]),
  ] as [string, (row: PointRow) => number | null | undefined, pass?: boolean][]
}

/** The law's table, one row a column (the points across), each with its exponent and law. Where
 *  some points' passes are the engine's own timer's and others the bench's (`passSource`), a pass
 *  row marks the engine's cells and fits no law — two timers are no curve —, and a line says it. */
export function lawTable(law: Law, rows: readonly PointRow[], minMs = 0.05) {
  const xs = rows.map((row) => row.x)
  const engineAt = rows.filter((row) => row.passSource === 'engine').map((row) => row.x)
  const mixed = engineAt.length > 0 && engineAt.length < rows.length
  const body = columns(rows, minMs).map(([name, read, pass]) => {
    const ys = rows.map(read)
    // A pass row across two timers: no law fitted, the engine's cells marked.
    const split = pass && mixed
    const exponent = split
      ? null
      : exponentOf(
          xs,
          ys.map((y) => y ?? Number.NaN),
        )
    const cells = ys.map((y, k) =>
      split && rows[k]!.passSource === 'engine' ? `${cell(y)} (engine)` : cell(y),
    )
    return [name, ...cells, exponent === null ? '—' : exponent.toFixed(2), lawName(exponent)]
  })
  const head = [law.x, ...xs.map((x) => String(x)), 'exponent', 'law']
  const note = mixed
    ? [
        `The passes at ${law.x} = ${engineAt.join(', ')} are the engine's own timer's: no frame of those points read whole on the bench's. A pass row mixes two timers and fits no law.`,
        '',
      ]
    : []
  return [`## Law: ${law.name} — should be ${law.should}`, '', ...note, table(head, body), ''].join(
    '\n',
  )
}
