import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import {
  statsReport,
  type StatsParts,
  type StatsReport,
  type StatsWindow,
} from '../../../../sdk-core/src/modules/stats/report.ts'
import { lazyReader } from './lazyReader.ts'
import { timeReader, type TimedWorld } from './timeReader.ts'
import type { ProfiledWorld } from './profile.ts'
import { sceneCounter, type StatsSceneNode } from './sceneTriangles.ts'
import { WINDOW_MS } from './frameSeries.ts'
import type { StatsFiled } from './filed.ts'
import { watchWorlds } from './watchWorlds.ts'
import { profileLines } from './profileLines.ts'
import { seriesViews, seriesViewsGpuMs } from './frameViews.ts'
import { profileAsked } from '../../session/host/debugMode.ts'
import { diagnoseBottleneck } from '../../diagnostic/time/frameProfile.ts'
import { FALLBACK_REFRESH_MS } from '../../frame/scale/scaleTargets.ts'
import type { CpuStepReader, CpuStepSummary } from '../../diagnostic/time/stage/profiler.ts'
import { CPU_STAGE_NAMES } from '../../diagnostic/time/stage/cpuStepTable.ts'

/** How often a report is built at most, ms: the collector's cache period, and the panel's refresh. */
export const STATS_PERIOD_MS = 250

/** What the collector watches: the frames a world draws, its frame time
 *  (`world.diagnostic.time`) and, for the `?profile` rows, a step window of its own. */
export interface StatsSource extends ProfiledWorld, TimedWorld {
  /** The world's scene: its visible meshes' triangles are counted for the scene section when the
   *  frame publishes no selected triangles. */
  scene?: StatsSceneNode
  /** A CPU step window of the collector's own: `read` summarises the images since its last read and
   *  opens it again; no other reader moves it; `close` stops it filing. */
  openCpuSteps?(): CpuStepReader
}

/** The collector: `report` builds the report of the last second; `stop` closes its readers. */
interface StatsCollector {
  /** The report of the window, at most one per `STATS_PERIOD_MS`; `null` before a frame. Its times
   *  are the engine's frame time as of its last one-second read; with `full` false (a folded panel
   *  needs only the summary) the `?profile` step window is not touched and the page's other worlds
   *  are not watched. */
  report(full?: boolean): StatsReport | null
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

/** The engine's bottleneck verdict over the report's figures. */
const bottleneckOf = (input: Parameters<Parameters<typeof statsReport>[2]>[0]) =>
  diagnoseBottleneck({ ...input, refreshMs: input.refreshMs ?? FALLBACK_REFRESH_MS }).bottleneck

/** What one collector holds: the frames filed since the module started (`StatsFiled`) and the
 *  readers it keeps. */
interface Collected {
  filed: StatsFiled
  worlds?: () => readonly StatsSource[]
  time: ReturnType<typeof timeReader>
  cpu: ReturnType<typeof lazyReader<CpuStepSummary>>
  scene: ReturnType<typeof sceneCounter>
  others: ReturnType<typeof watchWorlds> | null
}

/** Each CPU stage's row (`words.ts` key) and stage, in the profile's order, the instrument's own
 *  time last: made once. */
const CPU_STAGE_ROWS = [...CPU_STAGE_NAMES, 'diagnostic'].map(
  (stage) => [`cpu.${stage}`, stage] as const,
)

/** The window the report is made of, as of `now`; the CPU, page, profile and scene parts only for
 *  a full report. */
function windowAt(c: Collected, last: FrameMetrics, now: number, full: boolean): StatsWindow {
  const { world, series, profile } = c.filed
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
    held: series.idle(),
    gpuLast: c.time.gpuLast(),
  }
}

/**
 * Collects what the report is made of, loaded with the panel (`./panel/panel.ts`). Its times are
 * the engine's own instrument's (`world.diagnostic.time`, `timeReader`), read once a second: the
 * rate, the intervals, the CPU's and the GPU's times, the stages and the passes, one window and one
 * statistic, the engine's bottleneck verdict (`diagnoseBottleneck`) taken over it. Of the frames it
 * reads only what that instrument does not hold, filed since the module started (`filed`: which
 * views beside the main one a frame listed, whether a frame was drawn; their times are the
 * instrument's), trimmed to the last second. The report is built on
 * demand (`report`), at most once per `STATS_PERIOD_MS`, and only for a reader; the readers are open only while reports ask for them (`lazyReader`): the
 * time instrument for any report, the `?profile` step window and the other worlds' watches for a
 * full one. Returns the collector.
 */
export function collectStats(
  filed: StatsFiled,
  parts: StatsParts,
  worlds?: () => readonly StatsSource[],
): StatsCollector {
  const { world } = filed
  const others = parts.page && worlds ? watchWorlds(world, worlds) : null
  const c: Collected = {
    filed,
    worlds,
    time: timeReader(world),
    // The step window serves the `?profile` rows alone; the other worlds' watches close with it.
    cpu: lazyReader(
      parts.cpu && profileAsked() ? world.openCpuSteps?.bind(world) : undefined,
      others?.stop,
    ),
    scene: sceneCounter(() => world.scene, parts.scene, WINDOW_MS),
    others,
  }
  let builtAt = Number.NEGATIVE_INFINITY,
    cached: StatsReport | null = null,
    cachedFull = false

  const report = (full = true) => {
    const now = performance.now()
    const { last, series } = filed
    if (!last) return null
    c.time.keepOpen(now)
    if (full) c.cpu.keepOpen(now)
    // A cache a little younger than the period still serves, so a poller on the period never gets
    // a stale report from timer jitter; a summary-only cache does not serve a full read.
    if (cached && (cachedFull || !full) && now - builtAt < STATS_PERIOD_MS * 0.8) return cached
    // Frames of a held image do not come: the window is trimmed here as well.
    series.trim(now)
    c.time.read(now)
    if (full) {
      c.cpu.read(now)
      c.scene.update(now, last.selectedTriangles, filed.images)
    }
    cached = statsReport(windowAt(c, last, now, full), parts, bottleneckOf)
    builtAt = now
    cachedFull = full
    return cached
  }

  return {
    report,
    stop() {
      c.cpu.stop()
      c.time.stop()
    },
  }
}
