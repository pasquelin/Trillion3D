import { MIB } from '../../../../math/src/constants.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { FrameMetrics, FrameVerdict } from '../../contracts/metrics.ts'
import type {
  FrameBound,
  GpuStageTime,
  GpuTimeWindow,
  TimeStat,
  TimeWindow,
} from '../../diagnostic/frameTime.ts'
import {
  MEMORY_KINDS,
  SCENE_ROWS,
  SHADOW_COUNTS,
  SHADOW_TIME_COUNTERS,
  STATS_COUNTERS,
  type StatsUnitKind,
} from './counters.ts'
import { STATS_TABS, type StatsTab } from './descriptor.ts'

/**
 * The stats report: the last second of the world turned into the numbers the profiler panel shows.
 * Pure: it reads the frame's time as the engine's instrument read it (`world.diagnostic.time`,
 * `TimeWindow`) and returns rows, with no clock, no DOM and no GPU. Every section adds up to its
 * total through a remainder row that is always present, rows keep a fixed order and are never
 * sorted or dropped, and every time is the instrument's mean over the window, the medians said as
 * such: the one statistic of every reader (`../../diagnostic/frameTime.ts`).
 */

export interface StatsRow {
  /** Stable id: a `words.ts` key, or a GPU pass's own name when `raw`. */
  readonly key: string
  readonly raw?: boolean
  /** Mean over the last second; null = not measured (shown `—`). */
  readonly value: number | null
  /** Max over the last second (times only), null otherwise. */
  readonly max: number | null
  readonly unit: StatsUnitKind
  /** Bar: value / section total, 0..1; null for counters. */
  readonly share: number | null
  /** The section's remainder row. */
  readonly remainder?: boolean
  /** The 95th percentile beside `value` (its median) for a profile row, null when not measured. */
  readonly p95?: number | null
  /** A `?profile` row: a measure of its own, outside the section's sum, share and remainder. */
  readonly profile?: boolean
  /** The number a row's label names (`page.view.<index>` is "view <n>"): the label is the key's
   *  words with `{n}` replaced. */
  readonly n?: number
  /** A GPU stage's passes, in first-seen order. */
  readonly children?: readonly StatsRow[]
  /** A GPU pass row that sums several numbered passes of one family: how many. */
  readonly count?: number
  /** The row's value in words (an image's verdict, its causes), shown in place of `value`. */
  readonly text?: string
  /** What a count must reach (the main view's convergence): shown `value / target`, said reached
   *  once `value` is at least it — the count goes on past it. */
  readonly target?: number
  /** What a time row's mean is read with (its hint): its count, median and 95th percentile, and
   *  how far it may stand from the truth (`TimeStat`); a pass row that sums several passes, that
   *  bound alone. */
  readonly detail?: StatsDetail
  /** Shown greyed: a name no image had, a time within its bound of 0 (its clock cannot tell it
   *  from nothing), a convergence an older window's. */
  readonly faint?: boolean
}

/** A time's precision as a row's hint states it (`StatsRow.detail`). */
export type StatsDetail = Partial<Pick<TimeStat, 'n' | 'p50' | 'p95'>> & {
  readonly boundMs: number
}

/** What a time of the instrument gives a row: its mean and highest, and its precision. */
type StatLike = { readonly mean: number; readonly max: number } & StatsDetail

export interface StatsSection {
  readonly id: StatsTab
  readonly total: number | null
  readonly unit: StatsUnitKind
  /** Shadows: their times are inside the GPU total. */
  readonly includedIn?: 'gpu'
  readonly rows: readonly StatsRow[]
}

/** The figures the summary's hints read beside its lines (`TimeWindow`): each time's count,
 *  median, percentile and bound, the frames held and the stutters, what bound the frame, the two
 *  clocks' steps and the GPU samples taken and given up; each `null` unmeasured. */
interface StatsSummaryDetails {
  /** The intervals between two drawn images (`FrameWindow.intervalMs`). */
  readonly frame: TimeStat | null
  readonly cpu: TimeStat | null
  readonly gpu: TimeStat | null
  readonly idle: TimeStat | null
  /** Frames that drew no image over the window (`FrameWindow.held`). */
  readonly heldFrames: number | null
  readonly stutters: number | null
  /** What set the median interval (`FrameWindow.bound`): the one answer to what limits the frame,
   *  which the panel's "Limited by" and the details window's Overview both say. */
  readonly bound: FrameBound | null
  readonly quantumNs: number | null
  readonly cpuClockMs: number | null
  readonly sampledFrames: number | null
  readonly droppedSamples: number | null
}

/** The pose of the camera the watched world's image is seen through, as the page sets it: its
 *  `position`, metres, and its `rotation`, radians, turned in `order` — what a page writes back to
 *  set the camera where it stood. */
export interface StatsCameraPose {
  readonly position: readonly [x: number, y: number, z: number]
  readonly rotation: readonly [x: number, y: number, z: number]
  readonly order: string
}

/** The always-visible summary. */
interface StatsSummary {
  /** Images shown a second (`FrameWindow.shownRate`): the headline's rate; null with none shown. */
  readonly fps: number | null
  /** The time per image shown, `fps`'s inverse: the headline's ms; null with none shown. */
  readonly shownMs: number | null
  /** The window drew images and showed none: every one withheld (before the view has loaded, or a
   *  load blocked on slow streaming); the headline says so, the screen line and a display bound
   *  say nothing, as none reached it. */
  readonly withheld: boolean
  /** The mean interval of the drawn images, shown or withheld: what computing an image costs; its
   *  median and 95th percentile beside. */
  readonly frameMs: number | null
  readonly frameP50Ms: number | null
  readonly frameP95Ms: number | null
  /** The GPU time, the last one measured when `gpuLast` or `held`. */
  readonly gpuMs: number | null
  /** `gpuMs` of this frame's own image: null when `held` or `gpuLast`. */
  readonly gpuNowMs: number | null
  /** The mean main-thread time of a frame over the window. */
  readonly cpuMs: number | null
  /** The mean interval less the busier processor's mean: a difference, never a measured wait — it
   *  holds the wait for the next refresh and any device work between images —, so
   *  `frameMs` = max(`cpuMs`, `gpuMs`) + `waitMs` (`FrameWindow.waitMs`). */
  readonly waitMs: number | null
  /** What the processor that holds the frame must give up for one refresh fewer, and the rate
   *  that buys (`FrameWindow.toNextRefreshMs`); null at one refresh or when no processor holds it. */
  readonly toNextRefreshMs: number | null
  readonly rateAtNextRefresh: number | null
  readonly refreshMs: number | null
  /** The GPU's mean idle before an image, at most (`GpuTimeWindow.idleAtMost`), ms; null
   *  unmeasured. */
  readonly gpuIdleMs: number | null
  /** The watched world's place among the page's worlds, from 0 (the first made is the main
   *  view), and how many worlds the page has; the panel names them when there are several. */
  readonly worldIndex: number
  readonly worldCount: number
  /** The image shown, its number in the world and its time since the world started, ms
   *  (`FrameMetrics.image`, `imageAtMs`): the panel's clock, which a screenshot carries to find
   *  the image's record; `null` before a frame, or without a world. */
  readonly image: number | null
  readonly imageAtMs: number | null
  /** The camera's pose (`StatsWindow.camera`); `null` for a world with no camera. */
  readonly camera: StatsCameraPose | null
  /** No frame drawn in the last second (the window holds none). */
  readonly held: boolean
  /** The GPU time is an earlier image's (held image / no timestamp sample yet). */
  readonly gpuLast: boolean
  /** The refreshes an image typically stayed on screen over the window: the median interval over
   *  the refresh, rounded, at least 1; null without a measured interval or a refresh
   *  (`FrameWindow.refreshes`). */
  readonly refreshesPerImage: number | null
  /** Share of frames per refreshes held: 1, 2, 3, 4, 5+ → fps = (1000 / refreshMs) / n (5+ shown "≤ fps"). */
  readonly cadence: readonly {
    readonly refreshes: number
    readonly fps: number
    readonly share: number
  }[]
  readonly details: StatsSummaryDetails
}

/** One image of the main view as the panel's image strip draws it (`WhyImage`): its verdict, the
 *  reason the hold drew it by (`forced` by the still pose's measurement), the causes it names. */
export interface StatsStripImage {
  readonly verdict: FrameVerdict
  readonly because: string | null
  readonly causes: readonly string[]
}

export interface StatsReport {
  readonly summary: StatsSummary
  readonly sections: readonly StatsSection[] // in STATS_TABS order, only the parts switched on
  /** The main view's last images, oldest first, while the why instrument is read (the panel
   *  open); `null` else. */
  readonly strip: readonly StatsStripImage[] | null
}

/** What the page section reads of a world beside the watched one: its frame time instrument's
 *  last window (`world.diagnostic.time`), as the watched world's. */
export interface StatsWorldFigures {
  /** Images a second: 1000 over the window's mean interval; null before a read. */
  readonly fps: number | null
  /** The mean GPU time of its main images over the last window that timed one, ms. */
  readonly gpuMs: number | null
  /** The GPU time its views beside the main one took over the last second, ms: each view image
   *  drawn at its view's mean GPU time; null with no timed view image. */
  readonly viewsGpuMs: number | null
  /** The mean main-thread frame time over the window, ms. */
  readonly cpuMs: number | null
}

/** The page's figures behind the `page` section: the other worlds and the watched one's views. */
interface StatsPageWindow {
  /** The watched world's images a second over its time window, counted as the other worlds'
   *  are; null before a read. */
  readonly fps: number | null
  /** The watched world's mean GPU frame time over its time window, ms. */
  readonly gpuMs: number | null
  /** The GPU time of its views beside the main one over the last second, ms, counted as the
   *  other worlds' are; null with none. */
  readonly viewsGpuMs: number | null
  /** Each view beside the main one's mean GPU time over the watched world's time window, by the
   *  view's index (a hole is null). */
  readonly views: readonly (number | null)[]
  /** The page's other worlds. */
  readonly others: readonly StatsWorldFigures[]
}

/** A `?profile` measure: a median and a 95th percentile over the last second, ms. `raw` where
 *  `key` is an engine step's own name. */
export interface StatsProfileLine {
  readonly key: string
  readonly raw?: boolean
  readonly p50: number
  readonly p95: number
}

/** What the collector hands the report: the last second of the world. */
export interface StatsWindow {
  /** The frame's time over the instrument's last window (`world.diagnostic.time`); null before its
   *  first read, or for a world that has no such instrument. */
  readonly time: TimeWindow | null
  /** The GPU part of the last window that had a GPU sample: `time`'s, or an earlier one's when
   *  `gpuLast`. */
  readonly gpu: GpuTimeWindow | null
  /** Every CPU stage of the engine, in its order, the instrument's own time last: its row's
   *  `words.ts` key (`cpu.<stage>`) and its stage in `time.cpu`. */
  readonly cpuStages: readonly (readonly [key: string, stage: string])[]
  /** GPU stages to show, in pipeline order: every stage seen since the start (sticky). Unclassified
   *  passes go to stage key 'unclassified', the work outside the images to 'outside', last before
   *  the remainder. */
  readonly gpuStages: readonly string[]
  /** Pass names seen since the start, per stage, first-seen order (sticky). */
  readonly gpuPassesSeen: Readonly<Record<string, readonly string[]>>
  /** The last frame's counters (shadow counters, memory, scene). */
  readonly last: FrameMetrics
  /** The watched world's place among the page's worlds and their number. */
  readonly world: { readonly index: number; readonly count: number }
  /** The page's other worlds and the watched one's views; null when the section is not read. */
  readonly page: StatsPageWindow | null
  /** The `?profile` measures shown after the CPU rows, in order; none without the flag. */
  readonly profile: readonly StatsProfileLine[]
  /** The triangles of the scene's visible meshes, counted by the page, used when the frame
   *  publishes no selected triangles; null when not counted. */
  readonly sceneTriangles: number | null
  /** The pose of the watched world's camera as the report is built, the one the display froze on
   *  while it is paused; `null` for a world with no camera. */
  readonly camera: StatsCameraPose | null
  readonly held: boolean
  readonly gpuLast: boolean
  /** The `why` tab's section as its reader built it; `null` while the tab is not shown. */
  readonly why: StatsSection | null
  /** The main view's last images the image strip draws; `null` while the why instrument is not
   *  read (the panel folded). */
  readonly strip: readonly StatsStripImage[] | null
}

export type StatsParts = { readonly [T in StatsTab]: boolean } & { readonly panel: boolean }

/** What the report's time rows are made of (`StatsWindow`'s): the window, its GPU part, the GPU
 *  stages and passes shown, the CPU stages. */
export type StatsTimeSpan = Pick<
  StatsWindow,
  'time' | 'gpu' | 'cpuStages' | 'gpuStages' | 'gpuPassesSeen'
>

/** Refreshes a frame held that the cadence counts apart: this many and more are one bucket. */
export const CADENCE_BUCKETS = 5

const share = (value: number | null, total: number | null) =>
  value === null || total === null || !(total > 0) ? null : saturate(value / total)
const mib = (bytes: number | null | undefined) => (typeof bytes === 'number' ? bytes / MIB : null)

/** A row of a time or a size: its mean and share of `total`. */
const measured = (
  key: string,
  value: number | null,
  max: number | null,
  unit: StatsUnitKind,
  total: number | null,
  extra?: Partial<StatsRow>,
): StatsRow => ({ key, value, max, unit, share: share(value, total), ...extra })

/** The remainder row of a section: what its total holds beyond its rows, clamped at 0, and null when
 *  the total or no row was measured. */
function remainderRow(
  key: string,
  total: number | null,
  rows: readonly StatsRow[],
  unit: StatsUnitKind,
): StatsRow {
  const measuredRows = rows.filter((row) => row.value !== null)
  const value =
    total === null || measuredRows.length === 0
      ? null
      : Math.max(0, total - sum(measuredRows.map((row) => row.value!)))
  return measured(key, value, null, unit, total, { remainder: true })
}

/** A time's precision as its row's hint reads it (`StatsDetail`): its count, median and 95th
 *  percentile when it is one time of the instrument's, and its bound; nothing else of what it was
 *  read from (a stage's passes, a group's tally). */
const detailOf = ({ n, p50, p95, boundMs }: StatLike): StatsDetail =>
  n === undefined ? { boundMs } : { n, p50, p95, boundMs }

/** A row of a time of the instrument (`TimeStat`): its mean and highest, its share of `total`, its
 *  precision; null when the window did not measure it. A mean within its bound of 0 is greyed:
 *  its clock cannot tell it from nothing. */
const statRow = (
  key: string,
  stat: StatLike | undefined,
  total: number | null,
  extra?: Partial<StatsRow>,
) =>
  measured(key, stat?.mean ?? null, stat?.max ?? null, 'ms', total, {
    ...extra,
    ...(stat && { detail: detailOf(stat), faint: stat.mean <= stat.boundMs }),
  })

/** `rows` the longest mean first, the unmeasured last. */
const longestFirst = (rows: readonly StatsRow[]) =>
  [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1))

/** Each pass label's group, found once (`passGroup`). */
const groupOf = new Map<string, string>()

/** @internal A pass's group: its label without the number of the chunk, light or set it works on
 *  (`pagedShadow.render.cull 12` → `pagedShadow.render.cull`), so the passes of one family read as one row. */
export function passGroup(name: string) {
  let group = groupOf.get(name)
  if (group === undefined) groupOf.set(name, (group = name.replace(/\s+\d+$/, '')))
  return group
}

/** A group of a stage's passes: the means, the highest and the bounds of its passes summed, how
 *  many passes it holds, whether one was measured, and its one pass's own time. */
type PassGroup = {
  mean: number
  max: number
  boundMs: number
  count: number
  seen: boolean
  only?: TimeStat
}

/** A group's time as its row reads it: a group of one pass, that pass's own; of several, their
 *  sums and their bounds summed; `undefined` none measured. */
const groupStat = (group: PassGroup): StatLike | undefined =>
  !group.seen ? undefined : group.count === 1 && group.only ? group.only : group

/** A stage's passes by group (`passGroup`): each pass's mean over the images it ran in, and its
 *  highest, summed into its group. */
function passGroups(stage: GpuStageTime | undefined, names: readonly string[]) {
  const groups = new Map<string, PassGroup>()
  for (const name of names) {
    const key = passGroup(name),
      stat = stage?.passes[name]
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { mean: 0, max: 0, boundMs: 0, count: 0, seen: false }))
    group.mean += stat?.mean ?? 0
    group.max += stat?.max ?? 0
    group.boundMs += stat?.boundMs ?? 0
    group.count++
    group.seen ||= !!stat
    group.only = stat
  }
  return groups
}

/** The views drawn beside the main one (`GpuTimeWindow.views`), the longest first under one row:
 *  each view's mean over its own images, summed, its bound their bounds' sum; none without a
 *  view. Outside the section's sum. */
function viewsRow(gpu: GpuTimeWindow | null): StatsRow[] {
  const views = Object.entries(gpu?.views ?? {})
  if (!views.length) return []
  const children = views.map(([name, stat]) => statRow(name, stat, null, { raw: true }))
  const mean = sum(views.map(([, stat]) => stat.mean))
  const detail = { boundMs: sum(views.map(([, stat]) => stat.boundMs)) }
  return [
    measured('gpu.views', mean, null, 'ms', null, { children: longestFirst(children), detail }),
  ]
}

/** The GPU section: what the device did per frame, the image and the work outside it
 *  (`TimeWindow.gpu`): each stage of the pipeline by the mean of its passes' own shares over the
 *  images that ran it, the passes inside it, then what the frame holds beyond the timed passes,
 *  then the views beside the main one. The stages and passes are the window's sticky lists, in the
 *  pipeline's order: a reader sorts them as it wishes. */
function gpuSection(span: StatsTimeSpan, total: number | null): StatsSection {
  const { gpu } = span
  const stages = span.gpuStages.map((stage) => {
    const children = [...passGroups(gpu?.stages[stage], span.gpuPassesSeen[stage] ?? [])].map(
      ([name, group]) => statRow(name, groupStat(group), total, { raw: true, count: group.count }),
    )
    return statRow(`gpu.${stage}`, gpu?.stages[stage], total, { children })
  })
  const rows = [...stages, remainderRow('gpu.untimed', total, stages, 'ms'), ...viewsRow(gpu)]
  return { id: 'gpu', total, unit: 'ms', rows }
}

/** The CPU section's times: the stages the collector hands over, in its order (the instrument's
 *  own time last), then the rest of the frame. The stages are the instrument's means and highest of
 *  each stage's bounds per image; the total is the frame's whole main-thread time (`cpuFrameMs`),
 *  or the stages' sum when they pass it, so the rest row is never negative. Null when the window
 *  was not read. */
function cpuRows(span: StatsTimeSpan) {
  const cpu = span.time?.cpu
  const read = span.cpuStages.flatMap(([, stage]) => cpu?.[stage]?.mean ?? [])
  const frameMs = span.time?.frame.cpuMs?.mean ?? null
  const total = read.length ? Math.max(frameMs ?? 0, sum(read)) : frameMs
  const rows = span.cpuStages.map(([key, stage]) => statRow(key, cpu?.[stage], total))
  rows.push(remainderRow('cpu.rest', total, rows, 'ms'))
  return { total, rows }
}

/** The CPU section: its times (`cpuRows`), then the `?profile` rows when the page asked for them,
 *  measures of their own, outside the sum. */
function cpuSection(span: StatsWindow): StatsSection {
  const { total, rows } = cpuRows(span)
  // The profile rows are measures of their own: after the remainder, outside the sum and shares.
  for (const { key, raw, p50, p95 } of span.profile)
    rows.push({ key, raw, value: p50, p95, max: null, unit: 'ms', share: null, profile: true })
  return { id: 'cpu', total, unit: 'ms', rows }
}

/** What the device did per frame (`GpuTimeWindow`): the image and the work outside it, per round
 *  sampled (a round with none counts 0); with that work unmeasured, the image's alone, which the
 *  rows then fill; null with the image unmeasured. */
const deviceMsOf = (gpu: GpuTimeWindow | null) =>
  gpu?.frame ? gpu.frame.mean + (gpu.outside?.mean ?? 0) : null

/** A row's key in the history of its figure (`FrameHistory.series`): a section's row its own key,
 *  a row under another after its parent's. */
export const seriesKey = (key: string, parent?: string) =>
  parent === undefined ? key : `${parent}/${key}`

/**
 * Each time row of the GPU and CPU sections `span` gives — the stages and their pass groups, the
 * untimed remainder, the views beside the main one and each of them, the CPU stages and the rest —
 * by its series key (`seriesKey`), with its value as the row reads it (`StatsRow.value`, null
 * unmeasured): the figure a table's Avg shows and the history keeps of it, made by the report's own
 * sections, never a second sum.
 */
export function timeRowFigures(
  span: StatsTimeSpan,
  visit: (key: string, value: number | null) => void,
) {
  for (const row of [...gpuSection(span, deviceMsOf(span.gpu)).rows, ...cpuRows(span).rows]) {
    visit(row.key, row.value)
    for (const child of row.children ?? []) visit(seriesKey(child.key, row.key), child.value)
  }
}

type Counter = (typeof STATS_COUNTERS)[number]

/** The row of a counter from the last frame: a size in MiB, null when the frame does not publish it. */
function counterRow(
  { field, key, unit }: Counter,
  last: FrameMetrics,
  total: number | null = null,
): StatsRow {
  const value = last[field]
  return measured(key, unit === 'MiB' ? mib(value) : (value ?? null), null, unit, total)
}

/** The shadows section: the passes' times in the table's order, the last frame's, then the
 *  counters (the light count is the scene's, the pool's bytes the memory's). */
function shadowsSection(span: StatsWindow): StatsSection {
  const { last } = span
  const times = SHADOW_TIME_COUNTERS.map(({ field, key }) => ({ key, value: last[field] ?? null }))
  const measuredTimes = times.filter((time) => time.value !== null)
  const total = measuredTimes.length ? sum(measuredTimes.map((time) => time.value!)) : null
  const rows = times.map((time) => measured(time.key, time.value, null, 'ms', total))
  return {
    id: 'shadows',
    total,
    unit: 'ms',
    includedIn: 'gpu',
    rows: [...rows, ...SHADOW_COUNTS.map((c) => counterRow(c, last))],
  }
}

/** The memory section: the GPU memory the engine holds by kind, then every other resource. */
function memorySection(last: FrameMetrics): StatsSection {
  const total = mib(last.gpuAllocatedBytes)
  const rows = MEMORY_KINDS.map((c) => counterRow(c, last, total))
  rows.push(remainderRow('memory.other', total, rows, 'MiB'))
  return { id: 'memory', total, unit: 'MiB', rows }
}

/** The scene section: what the cut selected and drew, the pages and the pool, the lights. A frame
 *  that publishes no selected triangles gets the page's own count of the scene's visible
 *  triangles after the drawn ones. */
function sceneSection(span: StatsWindow): StatsSection {
  const { last } = span
  const rows = SCENE_ROWS.map((c) => counterRow(c, last))
  if (last.selectedTriangles == null && span.sceneTriangles != null) {
    const drawn = rows.findIndex((row) => row.key === 'scene.trianglesDrawn')
    rows.splice(
      drawn + 1,
      0,
      measured('scene.trianglesScene', span.sceneTriangles, null, 'count', null),
    )
  }
  return { id: 'scene', total: null, unit: 'count', rows }
}

/** The page section: how busy all the page's worlds keep the GPU and the main thread, as a share
 *  of each second (Σ msᵢ·fpsᵢ / 1000 ms: each world's mean GPU and CPU frame times times the
 *  frames it drew in the last second, so a held world costs nothing; the CPU's adds
 *  up, the worlds sharing one main thread; past 100 % the GPU times overlap). The GPU time of a
 *  world's views beside its main one over the second is added, and each of the watched world's
 *  views shows its last GPU frame time and its share of the world's frame, `view 2` the first
 *  beside the main one. None on a page of one world of one view. */
function pageSection(page: StatsPageWindow, summary: StatsSummary): StatsSection | null {
  if (page.others.length === 0 && page.views.length === 0) return null
  const watched: StatsWorldFigures = {
    fps: page.fps,
    gpuMs: page.gpuMs,
    viewsGpuMs: page.viewsGpuMs,
    cpuMs: summary.cpuMs,
  }
  let gpu: number | null = null,
    cpu: number | null = null
  for (const world of [watched, ...page.others]) {
    const fps = world.fps ?? 0
    if (world.gpuMs != null) gpu = (gpu ?? 0) + world.gpuMs * fps
    if (world.viewsGpuMs != null) gpu = (gpu ?? 0) + world.viewsGpuMs
    if (world.cpuMs != null) cpu = (cpu ?? 0) + world.cpuMs * fps
  }
  const busy = (key: string, msPerSecond: number): StatsRow => ({
    key,
    value: msPerSecond / 10,
    max: null,
    unit: '%',
    share: saturate(msPerSecond / 1000),
  })
  const rows: StatsRow[] = []
  if (gpu !== null) rows.push(busy('page.gpuBusy', gpu))
  if (cpu !== null) rows.push(busy('page.cpuBusy', cpu))
  const frame = page.views.reduce<number>((total, ms) => total + (ms ?? 0), page.gpuMs ?? 0)
  page.views.forEach((ms, index) => {
    if (ms != null)
      rows.push({
        ...measured(`page.view.${index}`, ms, null, 'ms', frame),
        n: index + 2,
      })
  })
  return rows.length ? { id: 'page', total: null, unit: '%', rows } : null
}

/** The share of the window's images per refreshes held, 1 to `CADENCE_BUCKETS` (the last one and
 *  more), from the instrument's shares; none without a measured interval or a refresh. */
function cadenceOf(time: TimeWindow | null): StatsSummary['cadence'] {
  const refreshMs = time?.refreshMs
  if (!time || !refreshMs || !time.frame.shares.length) return []
  const held = new Array<number>(CADENCE_BUCKETS).fill(0)
  for (const { refreshes, share } of time.frame.shares)
    held[Math.min(refreshes, CADENCE_BUCKETS) - 1] += share
  return held.map((share, i) => ({ refreshes: i + 1, fps: 1000 / refreshMs / (i + 1), share }))
}

/** Whether the window drew images and showed none (`StatsSummary.withheld`). */
const withheldOf = (frame: TimeWindow['frame'] | undefined) =>
  !!frame?.intervalMs && frame.shown === 0

/** The figures the summary's hints read from the instrument's window (`StatsSummaryDetails`): the
 *  display's pacing is no bound of images withheld, which never reached it. */
function detailsOf({ time, gpu }: StatsWindow, withheld: boolean): StatsSummaryDetails {
  const frame = time?.frame
  const bound = frame?.bound ?? null
  return {
    frame: frame?.intervalMs ?? null,
    cpu: frame?.cpuMs ?? null,
    gpu: gpu?.frame ?? null,
    idle: gpu?.idleAtMost ?? null,
    heldFrames: frame?.held ?? null,
    stutters: frame?.stutters ?? null,
    bound: withheld && bound === 'pacing' ? null : bound,
    quantumNs: time?.quantumNs ?? null,
    cpuClockMs: time?.cpuClockMs ?? null,
    sampledFrames: gpu?.sampledFrames ?? null,
    droppedSamples: gpu?.droppedSamples ?? null,
  }
}

/** The summary's figures from the instrument's window: the rate shown and its time, the drawn
 *  images' mean interval with its median and 95th percentile said apart, the processors' means,
 *  and the interval explained; the screen's figures none while every image was withheld. */
function timeFigures(span: StatsWindow) {
  const { time, gpu } = span
  const frame = time?.frame
  const gpuMs = gpu?.frame?.mean ?? null
  const shownRate = frame?.shownRate ?? null
  const withheld = withheldOf(frame)
  return {
    fps: shownRate,
    shownMs: shownRate && 1000 / shownRate,
    withheld,
    frameMs: frame?.intervalMs?.mean ?? null,
    frameP50Ms: frame?.intervalMs?.p50 ?? null,
    frameP95Ms: frame?.intervalMs?.p95 ?? null,
    gpuMs,
    // A held or earlier image's GPU time is shown as the last one measured but decides nothing.
    gpuNowMs: span.held || span.gpuLast ? null : gpuMs,
    cpuMs: frame?.cpuMs?.mean ?? null,
    waitMs: frame?.waitMs ?? null,
    // A refresh sooner buys no rate shown while every image is withheld.
    toNextRefreshMs: withheld ? null : (frame?.toNextRefreshMs ?? null),
    rateAtNextRefresh: withheld ? null : (frame?.rateAtNextRefresh ?? null),
    refreshMs: time?.refreshMs ?? null,
    gpuIdleMs: gpu?.idleAtMost?.mean ?? null,
    refreshesPerImage: withheld ? null : (frame?.refreshes ?? null),
    cadence: withheld ? [] : cadenceOf(time),
    details: detailsOf(span, withheld),
  }
}

/** The `why` tab while it is not read: its button shown, no row. */
const UNREAD_WHY: StatsSection = { id: 'why', total: null, unit: 'count', rows: [] }

/**
 * The report of `window` for the parts switched on: the summary, then one section per tab present,
 * in `STATS_TABS` order. Every time is the instrument's (`world.diagnostic.time`): means over its
 * window, the medians said as such; each section's rows and remainder add up to its total. What
 * holds the frame is the instrument's one answer (`StatsSummaryDetails.bound`), never a second
 * verdict.
 */
export function statsReport(span: StatsWindow, parts: StatsParts): StatsReport {
  const figures = timeFigures(span)
  const summary: StatsSummary = {
    ...figures,
    worldIndex: span.world.index,
    worldCount: span.world.count,
    image: span.last.image ?? null,
    imageAtMs: span.last.imageAtMs ?? null,
    camera: span.camera,
    held: span.held,
    gpuLast: span.gpuLast,
  }
  const builders: { readonly [T in StatsTab]: () => StatsSection | null } = {
    page: () => (span.page ? pageSection(span.page, summary) : null),
    gpu: () => gpuSection(span, deviceMsOf(span.gpu)),
    cpu: () => cpuSection(span),
    shadows: () => shadowsSection(span),
    memory: () => memorySection(span.last),
    scene: () => sceneSection(span),
    why: () => span.why ?? UNREAD_WHY,
  }
  const sections = STATS_TABS.filter((tab) => parts[tab]).flatMap((tab) => builders[tab]() ?? [])
  return { summary, sections, strip: parts.why ? span.strip : null }
}
