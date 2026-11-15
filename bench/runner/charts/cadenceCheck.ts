// The cadence chart's proof (#1598, `bench/kit/charts/cadence.ts`): a beat exists only in a browser on
// a display — the Dawn bench's clock is virtual —, so the chart's page is played in Chrome by the
// site play (`bench/runner/sitePlay/sitePlay.ts`) at each of its loads (`CADENCE_LOADS`), and its
// report (`trillion3d-site-play/2`, `sitePlay/report.ts`) is read here. A pass of a load fails when:
// - its beat wavers: the interval's 95th percentile stands more than one refresh above its median;
// - the GPU bounds the frame and waits past `IDLE_MS` an image (the panel's own wait, the mean
//   interval less the busier processor's mean, `explainWindow`): spare a resolution should take;
// - it draws under `LEAST_RATE` images a second while its resolution is automatic and its last
//   image above the floor the controller may go down to (`renderScaleBounds`).
//
//   node bench/runner/charts/cadenceCheck.ts <report>.json
//
// What the site play lacks to play the chart (its core left as it is): the chart's page — it plays
// `<site>/dist/site/examples/<page>.html`, the Debug section's address is the site's to give —, and
// a path that sets a setting to a value: a path clicks a button by its label (`beginPath`), a
// slider or a choice cannot be set. Until then each load is a play of its own, its values set by
// hand or by the page's address where the site's kit reads them.
import { readFileSync } from 'node:fs'
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/drawnQuality.ts'
import { renderScaleBounds } from '../../../packages/sdk-browser/src/frame/scale/renderScaleOption.ts'
import type { PathNumbers } from '../sitePlay/numbers.ts'

/** The loads the chart is played at, three of each dial, each read `seconds` while the bar moves:
 *  nothing, a middle and the top of the GPU's panes; nothing, half a 60 Hz refresh and past a 30
 *  Hz one of the script's milliseconds. */
export const CADENCE_LOADS = {
  gpuLoad: [0, 256, 1024],
  cpuLoad: [0, 8, 36],
  seconds: 10,
} as const

/** The most milliseconds a GPU that bounds the frame may wait an image: a few, under any refresh. */
export const IDLE_MS = 3
/** The fewest images a second a frame with room to lower its resolution may draw. */
export const LEAST_RATE = 30

/** A pass of a path as the report holds it: what the checker reads of it. */
interface PassRead {
  pass: number | null
  numbers: Pick<PathNumbers, 'images' | 'refreshMs' | 'rate' | 'bound' | 'waitMs'> & {
    intervalMs: Pick<NonNullable<PathNumbers['intervalMs']>, 'p50' | 'p95'> | null
  }
  quality: { end: { quality: DrawnQuality | null } }
}

/** The report of a site play, as the checker reads it. */
interface PlayReport {
  schema: string
  options: { display: { width: number; height: number; dpr: number } }
  paths: readonly { name: string; passes: readonly PassRead[] }[]
}

/** The least render scale the automatic resolution may go down to on `display`, whose canvas fills
 *  the viewport at its ratio. */
export const scaleFloor = ({ width, height, dpr }: PlayReport['options']['display']) =>
  renderScaleBounds('auto', width * dpr * height * dpr).min

/** Why the pass `read` fails, in words; none where it holds. */
export function passFailures({ numbers: n, quality }: PassRead, floor: number) {
  const failures: string[] = []
  const { intervalMs, refreshMs, rate, bound, waitMs } = n
  if (!n.images || !intervalMs || refreshMs === null) return ['no image read']
  if (intervalMs.p95 - intervalMs.p50 > refreshMs)
    failures.push(
      `the beat wavers: interval p95 ${intervalMs.p95.toFixed(2)} ms, more than a refresh of ${refreshMs.toFixed(2)} ms over its p50 ${intervalMs.p50.toFixed(2)} ms`,
    )
  if (bound === 'gpu' && waitMs !== null && waitMs > IDLE_MS)
    failures.push(`the GPU bounds the frame and waits ${waitMs.toFixed(2)} ms an image`)
  const drawn = quality.end.quality
  const scale = drawn?.render?.scale ?? null
  const lowerable = !!drawn?.resolution.dynamic && scale !== null && scale > floor
  if (rate !== null && rate < LEAST_RATE && lowerable)
    failures.push(
      `${rate.toFixed(1)} images a second at a render scale of ${scale.toFixed(3)}, above its floor ${floor.toFixed(3)}`,
    )
  return failures
}

/** Every pass of every path of `report` that fails, with why. */
export function checkCadence(report: PlayReport) {
  if (report.schema !== 'trillion3d-site-play/2')
    throw new Error(`CADENCE_CHECK: a site play's report, schema 2 (given ${report.schema})`)
  const floor = scaleFloor(report.options.display)
  return report.paths.flatMap(({ name, passes }) =>
    passes
      .map((read) => ({ path: name, pass: read.pass, failures: passFailures(read, floor) }))
      .filter(({ failures }) => failures.length > 0),
  )
}

if (import.meta.main) {
  const file = process.argv[2]
  if (!file) throw new Error('usage: cadenceCheck.ts <site play report>.json')
  const failed = checkCadence(JSON.parse(readFileSync(file, 'utf8')) as PlayReport)
  for (const { path, pass, failures } of failed)
    console.log(`${path}, pass ${pass}: ${failures.join('; ')}`)
  console.log(failed.length ? `${failed.length} passes fail` : 'every pass holds its beat')
  process.exitCode = failed.length ? 1 : 0
}
