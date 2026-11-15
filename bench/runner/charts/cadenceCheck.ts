// The cadence chart's proof (#1598, `bench/kit/charts/cadence.ts`): a beat exists only in a browser on
// a display — the Dawn bench's clock is virtual —, so the chart's page is played in Chrome by the
// site play (`bench/runner/sitePlay/sitePlay.ts`) at each pair of its loads (`CADENCE_LOADS`), and
// its report (`trillion3d-site-play/2`, `sitePlay/report.ts`) is read here. A report that proves
// nothing of the chart is refused by name (`reportRefusals`): another page's, a play that stopped, a
// path with no pass, a pair of loads no path plays. A pass of a load fails when:
// - its beat wavers: the interval's 95th percentile stands more than one refresh above its median;
// - the GPU bounds the frame and waits past `IDLE_MS` an image (the panel's own wait, the mean
//   interval less the busier processor's mean, `explainWindow`): spare a resolution should take;
// - it draws under `LEAST_RATE` images a second while its resolution is automatic and its last
//   image above the floor the controller may go down to (`renderScaleBounds`).
//
//   node bench/runner/charts/cadenceCheck.ts <report>.json
//
// The loads are played in one site play of the chart (`--chart cadence`, a `set:` path a pair of
// loads, `cadencePaths`), the command in `bench/runner/README.md` ("A chart"), which the check's
// test holds to these loads.
import type { DrawnQuality } from '../../../packages/sdk-browser/src/modules/stats/index.ts'
import { renderScaleBounds } from '../../../packages/sdk-browser/src/frame/scale/renderScaleOption.ts'
import { readJson } from '../../../scripts/git/repository-files.ts'
import type { PathNumbers } from '../sitePlay/numbers.ts'
import type { PathStep, SitePlayOptions } from '../sitePlay/options.ts'

/** The loads the chart is played at, three of each dial: nothing, a middle and the top of the
 *  GPU's panes; nothing, half a 60 Hz refresh and past a 30 Hz one of the script's milliseconds. */
export const CADENCE_LOADS = {
  gpuLoad: [0, 64, 256],
  cpuLoad: [0, 8, 36],
} as const

/** The most milliseconds a GPU that bounds the frame may wait an image: a few, under any refresh. */
export const IDLE_MS = 3
/** The fewest images a second a frame with room to lower its resolution may draw. */
export const LEAST_RATE = 30
/** The chart the check proves: its id, as the play names its page. */
const CHART = 'cadence'

/** A pass of a path as the report holds it: what the checker reads of it. */
interface PassRead {
  pass: number | null
  numbers: Pick<PathNumbers, 'images' | 'refreshMs' | 'rate' | 'bound' | 'waitMs'> & {
    intervalMs: Pick<NonNullable<PathNumbers['intervalMs']>, 'p50' | 'p95'> | null
  }
  quality: { end: { quality: DrawnQuality | null } }
}

/** A path of the play as the report holds it: its name, its kind, a `set` path's settings by key,
 *  and its passes. */
interface PathReport {
  name: string
  kind: PathStep['kind']
  settings?: readonly (readonly [key: string, value: string])[]
  passes: readonly PassRead[]
}

/** The report of a site play, as the checker reads it. */
interface PlayReport {
  schema: string
  stopped: string | null
  options: Pick<SitePlayOptions, 'display' | 'page' | 'chart'>
  paths: readonly PathReport[]
}

/** Every pair of loads the chart is played at: each GPU load with each script load, in order. */
const loadPairs = () =>
  CADENCE_LOADS.gpuLoad.flatMap((gpuLoad) =>
    CADENCE_LOADS.cpuLoad.map((cpuLoad) => ({ gpuLoad, cpuLoad })),
  )

/** A pair of loads as a `set` path names it: `gpuLoad=64+cpuLoad=8`. */
const loadName = ({ gpuLoad, cpuLoad }: { gpuLoad: number; cpuLoad: number }) =>
  `gpuLoad=${gpuLoad}+cpuLoad=${cpuLoad}`

/** The site play's `--paths` that plays the chart at every pair of its loads, a `set` path each:
 *  the README's command gives these. */
export const cadencePaths = () =>
  loadPairs()
    .map((pair) => `set:${loadName(pair)}`)
    .join(',')

/** What `settings` give, whatever their order: each key and its value read as a number. */
const givenOf = (settings: PathReport['settings'] = []) =>
  settings
    .map(([key, value]) => `${key}=${Number(value)}`)
    .sort()
    .join('+')

/** The least render scale the automatic resolution may go down to on `display`, whose canvas fills
 *  the viewport at its ratio. */
export const scaleFloor = ({ width, height, dpr }: SitePlayOptions['display']) =>
  renderScaleBounds('auto', width * dpr * height * dpr).min

/**
 * Why `report` proves nothing of the chart, in words; none where it is a whole play of it: a play
 * of the chart's page, played to its end, every path read, each pair of loads played by a `set` path
 * that gives those two loads alone.
 */
export function reportRefusals({ options, stopped, paths }: PlayReport) {
  const refusals: string[] = []
  if (!options.chart || options.page !== CHART)
    refusals.push(
      `a play of the ${options.chart ? 'chart' : 'page'} ${options.page}, not of the chart ${CHART}`,
    )
  if (stopped !== null) refusals.push(`the play stopped: ${stopped}`)
  for (const { name, passes } of paths)
    if (!passes.length) refusals.push(`the path ${name} holds no pass`)
  const given = new Set(
    paths.filter(({ kind }) => kind === 'set').map(({ settings }) => givenOf(settings)),
  )
  for (const pair of loadPairs()) {
    const asked = Object.entries(pair).map(([key, load]) => [key, String(load)] as const)
    if (!given.has(givenOf(asked))) refusals.push(`no path plays ${loadName(pair)}`)
  }
  return refusals
}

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

/** Every pass of every path of `report` that fails, with why; a report of another schema, or one
 *  that proves nothing of the chart (`reportRefusals`), refused by name. */
export function checkCadence(report: PlayReport) {
  if (report.schema !== 'trillion3d-site-play/2')
    throw new Error(`CADENCE_CHECK: a site play's report, schema 2 (given ${report.schema})`)
  const refusals = reportRefusals(report)
  if (refusals.length)
    throw new Error(
      `CADENCE_CHECK_REFUSED: the report proves nothing of the chart: ${refusals.join('; ')}`,
    )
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
  const failed = checkCadence(readJson(file) as PlayReport)
  for (const { path, pass, failures } of failed)
    console.log(`${path}, pass ${pass}: ${failures.join('; ')}`)
  console.log(failed.length ? `${failed.length} passes fail` : 'every pass holds its beat')
  process.exitCode = failed.length ? 1 : 0
}
