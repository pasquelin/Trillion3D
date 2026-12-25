import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import {
  finiteOrNull,
  type TimeOptions,
  type TimeWindow,
} from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { StatsTab } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import {
  statsReport,
  type StatsCameraPose,
  type StatsParts,
  type StatsReport,
  type StatsStripImage,
  type StatsWindow,
} from '../../../../sdk-core/src/modules/stats/report.ts'
import type { WhyViewRole, WhyWindow } from '../../diagnostic/why/types.ts'
import { READER_EVERY } from '../../diagnostic/time/gpu/cadence.ts'
import { rateOf } from '../../../../sdk-core/src/diagnostic/frameStatistics.ts'
import { fileShown, shownInterval } from '../../../../sdk-core/src/modules/stats/shownImage.ts'
import { lazyReader, type ReaderState } from './lazyReader.ts'
import { timeReader, type TimedWorld } from './timeReader.ts'
import { keepLast, whyReader, type WhyWorld } from './whyReader.ts'
import { whySection } from './whySection.ts'
import type { ProfiledWorld } from './profile.ts'
import { sceneCounter, type StatsSceneNode } from './sceneTriangles.ts'
import { WINDOW_MS } from './frameSeries.ts'
import { fileStats, type StatsFiled } from './filed.ts'
import { watchWorlds } from './watchWorlds.ts'
import { frameHistory, type FrameHistory } from './history.ts'
import { profileLines } from './profileLines.ts'
import { seriesViews, seriesViewsGpuMs } from './frameViews.ts'
import { profileAsked } from '../../session/host/debugMode.ts'
import type { CpuStepReader, CpuStepSummary } from '../../diagnostic/time/stage/profiler.ts'
import { CPU_STAGE_NAMES } from '../../diagnostic/time/stage/cpuStepTable.ts'
import type { ViewWorld } from './panel/tools.ts'

/** How often a report is built at most, ms: the collector's cache period, and the panel's refresh. */
export const STATS_PERIOD_MS = 250
/** How old a report may be and still serve, ms: a little less than the period, so a poller on the
 *  period never gets a stale report from timer jitter; the why reader reads at this pace too, so
 *  every report a tick builds holds the images drawn since the last. */
const STATS_FRESH_MS = STATS_PERIOD_MS * 0.8

/** The panel's own main-thread time over the last second: `ms`, and `n` the spans timed in it,
 *  each ± one CPU clock step (its ticks, and the reads and draws a viewer's pointer or clicks ask
 *  between them). */
export interface PanelCost {
  ms: number
  n: number
}

/** What the panel's viewer asked of the instruments, by its controls: the images between two GPU
 *  samples (`null` while the viewer chose none: the panel's own cadence, `timedEvery`), whether the
 *  still pose is measured (`TimeOptions.drawStill`), whether the details window is open, the
 *  display paused (no window read: the figures stay), the view role the `why` counts read; and the
 *  panel's own cost (`PanelCost`), `null` before a tick. */
export interface StatsAsk {
  every: number | null
  drawStill: boolean
  details: boolean
  paused: boolean
  role: WhyViewRole
  panel: PanelCost | null
}

/** What a panel asks before its viewer touches a control: the time read lightly, nothing more. */
const askedNothing = (): StatsAsk => ({
  every: null,
  drawStill: false,
  details: false,
  paused: false,
  role: 'main',
  panel: null,
})

/** The images between two GPU samples as the time reader is opened with them, the cadence in
 *  force: the viewer's choice, else the panel's own — one image in `READER_EVERY`, every image
 *  while the details window is open (the details read each stage and pass on every image; the
 *  panel closed costs nothing more). */
export const timedEvery = ({ every, details }: StatsAsk) => every ?? (details ? 1 : READER_EVERY)

/** The time reader's options from what the viewer asked: `drawStill` only when asked. */
const timeOptions = (ask: StatsAsk): TimeOptions => {
  const every = timedEvery(ask)
  return ask.drawStill ? { every, drawStill: true } : { every }
}

/** What the collector watches: the frames a world draws, its frame time
 *  (`world.diagnostic.time`), why its images were drawn or held (`world.diagnostic.why`) and, for
 *  the `?profile` rows, a step window of its own; and what the panel's own controls change of it,
 *  its view mode and its cut's freeze (`ViewWorld`). */
export interface StatsSource extends ProfiledWorld, TimedWorld, ViewWorld {
  /** The canvas the world draws into: a snap's picture is read from it (`snap.ts`). */
  readonly canvas?: HTMLCanvasElement
  /** The world's scene: its visible meshes' triangles are counted for the scene section when the
   *  frame publishes no selected triangles. */
  scene?: StatsSceneNode
  /** The camera the world's image is seen through: its pose is shown and saved
   *  (`StatsCameraPose`). */
  readonly camera?: {
    readonly position: { readonly x: number; readonly y: number; readonly z: number }
    readonly rotation: {
      readonly x: number
      readonly y: number
      readonly z: number
      readonly order: string
    }
  }
  /** A CPU step window of the collector's own: `read` summarises the images since its last read and
   *  opens it again; no other reader moves it; `close` stops it filing. */
  openCpuSteps?(): CpuStepReader
  diagnostic?: TimedWorld['diagnostic'] & WhyWorld['diagnostic'] & ViewWorld['diagnostic']
}

/** A time window as the engine gave it, with the options its reader was opened with. */
type StatsTimeWindow = TimeWindow & { readonly options: TimeOptions }

/** The instruments' last windows as the engine gave them (`StatsKeptWindows`, its last of
 *  each): the why window — the last read while the panel was open, kept once it is folded —, and the
 *  time window; `null` before one, or since the window was reset or another world chosen. */
export interface StatsWindows {
  why: WhyWindow | null
  time: StatsTimeWindow | null
}

/** The instruments' windows the collector read over the last minute, oldest first, as the engine
 *  gave them: the why windows (read while the panel is open) and the time windows; emptied
 *  by a reset or another world chosen. */
export interface StatsKeptWindows {
  why: WhyWindow[]
  time: StatsTimeWindow[]
}

/** The windows kept of each instrument for the report: the last minute's. */
const KEPT_MS = 60_000

/** The collector: `report` builds the report of the last second; `stop` closes its readers. */
export interface StatsCollector {
  /** The report of the window, at most one per `STATS_PERIOD_MS`; `null` before a frame. Its times
   *  are the engine's frame time as of its last one-second read; with `full` false (a folded panel
   *  needs only the summary) the `?profile` step window is not touched and the page's other worlds
   *  are not watched. The why instrument is read only for a full report; its section is built for the `why` `tab`. */
  report(full?: boolean, tab?: StatsTab): StatsReport | null
  /** What the viewer asked (`StatsAsk`), which the panel's controls write. */
  readonly ask: StatsAsk
  /** The rate of the last image shown of the world read: 1000 over its interval from the image
   *  shown before it (`fileShown`), never a mean; `null` unmeasured. While the display is paused,
   *  the one it froze on. */
  shownRate(): number | null
  /** `listener` called as each image of the world read is shown, once its interval is filed
   *  (`fileShown`), whichever world the viewer chooses; `null` takes it off. */
  onShown(listener: (() => void) | null): void
  /** Builds the next report anew, after the viewer changed what is asked; the time reader is
   *  opened again at it only when the options it reads with changed (`timeOptions`), its last
   *  window standing till the new one reads. */
  refresh(): void
  /** The time reader's options in force: what it reads with, or will at its next opening. */
  timed(): TimeOptions
  /** Points the `why` tab's image rows at `image`, one of the strip's (`StatsReport.strip`; `null`,
   *  or one the strip no longer holds, the last); the next report is built anew when it changed. */
  select(image: StatsStripImage | null): void
  /** Forgets the why images and counts and the windows read: the window starts again. */
  reset(): void
  /** Where the readers stand. */
  readers(): { why: ReaderState; time: ReaderState }
  /** The last minutes, a point a second, and each row's mean a second (`FrameHistory`). */
  history(): FrameHistory
  /** The instruments' last windows (`StatsWindows`). */
  windows(): StatsWindows
  /** The instruments' windows of the last minute (`StatsKeptWindows`). */
  kept(): StatsKeptWindows
  /** The pose of the world read's camera, the one the display froze on while it is paused;
   *  `null` for a world with no camera. */
  camera(): StatsCameraPose | null
  /** Where the world read stands among the page's (`count` 0 when it is not among them), and
   *  whether it has drawn no frame since it was chosen (its report waits for one). */
  world(): { index: number; count: number; waiting: boolean }
  /** The world read: the panel's own, or the one the viewer chose among the page's. */
  watched(): StatsSource
  /** Reads the page's world at `index` (its place among the page's): its frames filed from now,
   *  every reader opened on it anew and every window emptied; the panel's own world again once a
   *  world chosen is gone from the page. Nothing for the world already read or none there. */
  watchAt(index: number): void
  /** Takes the idle timer off, lets the other worlds go and closes the readers; the frames filed
   *  (`StatsFiled`) are stopped by their owner. */
  stop(): void
}

/** The page's worlds in a stats report: where the watched one stands among them. */
function worldPlace(world: StatsSource, worlds: readonly StatsSource[]) {
  const index = worlds.indexOf(world)
  // A watched world that is not in the list has no place among them: no tag.
  return index < 0 ? { index: 0, count: 0 } : { index, count: worlds.length }
}

/** The page section's figures: the other worlds (watched while a full report is asked) and the
 *  watched world's views, null when the page has neither. */
function pageWindow(c: Collected, now: number): StatsWindow['page'] {
  const watched = c.others?.read(now) ?? [],
    gpu = c.time.gpu(),
    { series } = c.filed
  const views = seriesViews(series.views, gpu?.views)
  if (!watched.length && !views.length) return null
  return {
    fps: c.time.time()?.frame.rate ?? null,
    gpuMs: gpu?.frame?.mean ?? null,
    viewsGpuMs: views.length ? seriesViewsGpuMs(series.views, gpu?.views) : null,
    views,
    others: watched,
  }
}

/** What one collector holds of the world it reads: the frames filed (`StatsFiled`: since the
 *  module started, or since the world was chosen), the readers it keeps and the windows read. */
interface Collected {
  filed: StatsFiled
  worlds?: () => readonly StatsSource[]
  ask: StatsAsk
  time: ReturnType<typeof timeReader>
  why: ReturnType<typeof whyReader>
  cpu: ReturnType<typeof lazyReader<CpuStepSummary>>
  scene: ReturnType<typeof sceneCounter>
  others: ReturnType<typeof watchWorlds> | null
  kept: StatsKeptWindows
  history: FrameHistory
  /** Whether the next time window read spans a pause (`StatsAsk.paused`: no window read while it
   *  lasted, the readers open): left out (`readWindows`). */
  spansPause: boolean
  /** The frame the display froze on while it is paused (`StatsAsk.paused`): every report built
   *  meanwhile — a tick's, a reread the viewer asks — shows it, its image and time with it. */
  pausedLast: FrameMetrics | undefined
  /** The camera's pose the display froze on while it is paused, with `pausedLast`. */
  pausedPose: StatsCameraPose | null | undefined
}

/** The pose of `world`'s camera as it stands (`StatsCameraPose`), `null` with none. */
function cameraPose(world: StatsSource): StatsCameraPose | null {
  const camera = world.camera
  if (!camera) return null
  const { position: p, rotation: r } = camera
  return { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], order: r.order }
}

/** The camera's pose the display shows: the one it froze on while paused, else as it stands. */
const shownPose = (c: Collected) =>
  c.pausedPose === undefined ? cameraPose(c.filed.world) : c.pausedPose

/** Each CPU stage's row (`words.ts` key) and stage, in the profile's order, the instrument's own
 *  time last: made once. */
const CPU_STAGE_ROWS = [...CPU_STAGE_NAMES, 'diagnostic'].map(
  (stage) => [`cpu.${stage}`, stage] as const,
)

/** The window the report is made of, as of `now`; the CPU, page, profile and scene parts only for
 *  a full report, the image strip while the why instrument is read (`why.read`), the `why` tab's
 *  section while that tab is shown (`why.tab`). */
function windowAt(
  c: Collected,
  last: FrameMetrics,
  now: number,
  full: boolean,
  why: { read: boolean; tab: boolean },
): StatsWindow {
  const { world, series, profile } = c.filed
  const tally = c.why.tally()
  return {
    time: c.time.time(),
    gpu: c.time.gpu(),
    cpuStages: CPU_STAGE_ROWS,
    gpuStages: c.time.stages(),
    gpuPassesSeen: c.time.passesSeen(),
    last,
    world: worldPlace(world, c.worlds?.() ?? [world]),
    page: full ? pageWindow(c, now) : null,
    profile: full && profile ? profileLines(profile.taken(now), c.cpu.last()) : [],
    sceneTriangles: full ? c.scene.count() : null,
    camera: shownPose(c),
    held: series.idle(),
    gpuLast: c.time.gpuLast(),
    why: why.tab ? whySection(tally, c.ask.role, c.time.time(), c.ask.panel, last) : null,
    strip: why.read ? tally.images : null,
  }
}

/** Reads the instruments' windows due at `now`: the time's, and while the why instrument is read
 *  (`why`) its own, the time images kept beside it; each window kept for the minute, and in the
 *  history (`FrameHistory`: the causes a why window named go to the time window's point). A window
 *  that spans a pause, or a why window across a session's opening, is left out of all of it (the
 *  why reader decides its own: `whyReader`), so no window kept nor point presents either as one
 *  second. */
function readWindows(c: Collected, now: number, why: boolean) {
  const next = c.time.read(now)
  const time = c.spansPause ? null : next
  if (next) c.spansPause = false
  const window = why ? c.why.read(now, time?.images ?? null) : null
  if (window) {
    keepLast(c.kept.why, [window], KEPT_MS / STATS_PERIOD_MS)
    c.history.note(window)
  }
  if (!time) return
  keepLast(c.kept.time, [{ ...time, options: c.time.options() }], KEPT_MS / WINDOW_MS)
  const shown = { cpuStages: CPU_STAGE_ROWS, gpuStages: c.time.stages() }
  c.history.push({ time, gpu: time.gpu, ...shown, gpuPassesSeen: c.time.passesSeen() }, now)
}

/** A report while the display is paused: no window read, the readers kept open; the next time
 *  window, and the next why window when it is read (`why`), span the pause. */
function pauseWindows(c: Collected, why: boolean) {
  c.spansPause = true
  if (why) c.why.skip()
}

/** The readers one collector keeps over `filed` (`Collected`), each open only while a report asks
 *  for it. */
function collected(
  filed: StatsFiled,
  parts: StatsParts,
  worlds: (() => readonly StatsSource[]) | undefined,
  ask: StatsAsk,
): Collected {
  const { world } = filed
  const others = parts.page && worlds ? watchWorlds(world, worlds) : null
  return {
    filed,
    worlds,
    ask,
    time: timeReader(world, () => timeOptions(ask)),
    why: whyReader(world, STATS_FRESH_MS),
    // The step window serves the `?profile` rows alone; the other worlds' watches close with it.
    cpu: lazyReader(
      parts.cpu && profileAsked() ? world.openCpuSteps?.bind(world) : undefined,
      others?.stop,
    ),
    scene: sceneCounter(() => world.scene, parts.scene, WINDOW_MS),
    others,
    kept: { why: [], time: [] },
    history: frameHistory(),
    spansPause: false,
    pausedLast: undefined,
    pausedPose: undefined,
  }
}

/** The reports of `c`, each built at most once per `STATS_PERIOD_MS` (`report`), and what has the
 *  next one built anew (`anew`). */
function cachedReports(c: Collected, parts: StatsParts) {
  const { filed, ask } = c
  let builtAt = Number.NEGATIVE_INFINITY,
    cached: StatsReport | null = null,
    cachedFull = false,
    cachedWhy = false
  const report = (full = true, tab?: StatsTab) => {
    const now = performance.now()
    const { last, series } = filed
    if (!last) return null
    const read = full && parts.why
    const why = { read, tab: read && tab === 'why' }
    c.time.keepOpen(now)
    if (full) c.cpu.keepOpen(now)
    // The why instrument records while the panel is open, for its image strip on every tab: a
    // summary-only report (the panel folded) closes it.
    if (read) c.why.keepOpen(now)
    else c.why.release()
    // A cache younger than `STATS_FRESH_MS` serves; a summary-only cache does not serve a full
    // read, nor one of the `why` tab another's.
    const fresh = now - builtAt < STATS_FRESH_MS
    if (cached && (cachedFull || !full) && cachedWhy === why.tab && fresh) return cached
    // Frames of a held image do not come: the window is trimmed here as well.
    series.trim(now)
    if (ask.paused) pauseWindows(c, read)
    else readWindows(c, now, read)
    // Paused, the frame shown stays the one the display froze on, whatever is read meanwhile.
    // A copy: the engine writes its metrics in place every frame.
    c.pausedLast = ask.paused ? (c.pausedLast ?? { ...last }) : undefined
    c.pausedPose = ask.paused ? shownPose(c) : undefined
    const shown = c.pausedLast ?? last
    if (full) {
      c.cpu.read(now)
      c.scene.update(now, shown.selectedTriangles, filed.images)
    }
    cached = statsReport(windowAt(c, shown, now, full, why), parts)
    builtAt = now
    cachedFull = full
    cachedWhy = why.tab
    return cached
  }
  return { report, anew: () => void (cached = null) }
}

/**
 * The last image shown's interval of the world `into` files, filed from each of its frames
 * (`StatsFiled.onFiled`) here, with the instruments, never in the core: O(1), nothing made a frame
 * (`fileShown`). It starts from the last image shown the core filed before it
 * (`StatsFiled.lastShownMs`): a world that holds its image sends no frame but the held one after
 * it, and the image on screen as the panel arrives is that image. The listener `listening` returns
 * is called as each image is shown while that world is the one `reading` returns: the module's own
 * world keeps its interval while another is read.
 */
function followShown(
  into: StatsFiled,
  reading: () => StatsFiled,
  listening: () => (() => void) | null,
) {
  const shown = shownInterval()
  shown.ms = finiteOrNull(into.lastShownMs)
  into.onFiled = (metrics) => {
    if (fileShown(shown, metrics) && reading() === into) listening()?.()
  }
  return shown
}

/** The readers of `c` closed, and the frames of a world chosen let go: the module's `own` are its owner's. */
function closeReaders(c: Collected, own: StatsFiled) {
  c.cpu.stop()
  c.time.stop()
  c.why.stop()
  if (c.filed !== own) c.filed.stop()
}

/** What the readers of `c` kept, forgotten. */
function forgetRead(c: Collected) {
  c.why.reset()
  c.kept = { why: [], time: [] }
  c.history.clear()
}

/** The rate of the frames shown every `ms()`; while `ask` is paused, the one the display froze on. */
function frozenRate(ask: StatsAsk, ms: () => number | null) {
  let rate: number | null = null
  return () => {
    if (ask.paused) return rate
    const every = ms()
    return (rate = every === null ? null : rateOf(every))
  }
}

/**
 * Collects what the report is made of, loaded with the panel (`./panel/panel.ts`). Its times are
 * the engine's own instrument's (`world.diagnostic.time`, `timeReader`), read once a second: the
 * rate, the intervals, the CPU's and the GPU's times, the stages and the passes, one window and one
 * statistic, what bound the frame its own (`FrameWindow.bound`). Of the frames it
 * reads only what that instrument does not hold, filed since the module started (`filed`: which
 * views beside the main one a frame listed, whether a frame was drawn; their times are the
 * instrument's), trimmed to the last second. The report is built on demand (`report`), at most
 * once per `STATS_PERIOD_MS`, and only for a reader; the readers are open only while reports ask
 * for them (`lazyReader`): the time instrument for any report, with what the viewer asked
 * (`ask`: one image in `READER_EVERY` unless asked more, the still pose drawn only when asked),
 * the `?profile` step window and the other worlds' watches for a full one, the why instrument
 * (`world.diagnostic.why`) for a full one as well (the panel open: its image strip stands on every
 * tab, the `why` section is built for that tab alone), four times a second. The viewer
 * may read another of the page's `worlds` (`watchAt`): its frames are filed by the collector
 * from then on, and let go with it. Returns the collector.
 */
export function collectStats(
  filed: StatsFiled,
  parts: StatsParts,
  worlds?: () => readonly StatsSource[],
  ask: StatsAsk = askedNothing(),
): StatsCollector {
  let c = collected(filed, parts, worlds, ask),
    reports = cachedReports(c, parts)
  let shownListener: (() => void) | null = null
  const reading = () => c.filed,
    listening = () => shownListener
  const ownShown = followShown(filed, reading, listening)
  let shown = ownShown
  const pageWorlds = () => worlds?.() ?? [filed.world]
  const watch = (world: StatsSource) => {
    closeReaders(c, filed)
    c = collected(world === filed.world ? filed : fileStats(world, parts), parts, worlds, ask)
    shown = c.filed === filed ? ownShown : followShown(c.filed, reading, listening)
    reports = cachedReports(c, parts)
  }
  return {
    report(full, tab) {
      // A world chosen that the page let go gives the panel back to its own.
      if (c.filed !== filed && !pageWorlds().includes(c.filed.world)) watch(filed.world)
      return reports.report(full, tab)
    },
    ask,
    shownRate: frozenRate(ask, () => shown.ms),
    onShown(listener) {
      shownListener = listener
    },
    refresh() {
      c.time.follow()
      reports.anew()
    },
    timed: () => timeOptions(ask),
    select(image) {
      if (c.why.select(image)) reports.anew()
    },
    reset() {
      forgetRead(c)
      reports.anew()
    },
    readers: () => ({ why: c.why.state(), time: c.time.state() }),
    history: () => c.history,
    windows: () => ({ why: c.kept.why.at(-1) ?? null, time: c.kept.time.at(-1) ?? null }),
    kept: () => c.kept,
    camera: () => shownPose(c),
    world: () => ({ ...worldPlace(c.filed.world, pageWorlds()), waiting: !c.filed.last }),
    watched: () => c.filed.world,
    watchAt(index) {
      const next = pageWorlds()[index]
      if (next && next !== c.filed.world) watch(next)
    },
    stop() {
      closeReaders(c, filed)
      filed.onFiled = null
    },
  }
}
