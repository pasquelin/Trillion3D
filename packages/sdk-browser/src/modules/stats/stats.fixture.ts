// A world whose two instruments the stats module reads (`world.diagnostic.time`, `.why`), each
// reader's openings, options, reads and closes counted, for the panel's tests.
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type {
  TimeImage,
  TimeOptions,
  TimeWindow,
} from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { WhyImage, WhyWindow } from '../../diagnostic/why/types.ts'
import { collectStats, type StatsSource } from './collect.ts'
import { fileStats } from './filed.ts'

const stat = (mean: number, boundMs = 0.1) => ({
  n: 4,
  mean,
  p50: mean,
  p95: mean,
  max: mean,
  boundMs,
})

/** A main image of frame `frame`, `verdict`, drawn because `because`, naming `causes`. */
export const whyImage = (
  frame: number,
  verdict: WhyImage['verdict'] = 'drawn',
  because: string | null = 'viewMoved',
  causes: string[] = ['viewMoved'],
): WhyImage => ({
  frame,
  viewImage: frame,
  image: frame,
  atMs: frame * 16,
  view: 0,
  role: 'main',
  verdict,
  because,
  reasons: [],
  term: null,
  causes,
  answer: null,
  retryInMs: null,
  compile: null,
  notDrawn: null,
})

/** Frame `frame`'s time image: a 16.7 ms interval, its GPU `gpuMs`. */
export const timeImage = (frame: number, verdict: TimeImage['verdict'], gpuMs: number) =>
  ({
    frame,
    image: frame,
    atMs: frame * 16,
    verdict,
    intervalMs: 16.7,
    refreshes: 2,
    bound: 'gpu',
    cpuMs: 1.5,
    gpuMs,
    outsideMs: 0.2,
    waitMs: 7.2,
    toNextRefreshMs: 1.2,
  }) satisfies TimeImage

/** A why window of the main view's `images` and a reflection's one image. */
export const whyWindow = (images: WhyImage[]): WhyWindow => ({
  frames: { from: 10, to: 10 + images.length },
  images,
  counts: {
    main: { verdicts: { drawn: images.length }, reasons: {}, terms: {}, causes: { viewMoved: 2 } },
    planarReflection: { verdicts: { still: 1 }, reasons: {}, terms: {}, causes: {} },
  },
  progress: { sinceChange: 3, forgetting: 12, images: 3, needed: 16 },
})

/** A time window of a 60 Hz display, its frame GPU 9.5 ms, its CPU's instrument 0.05 ms, no
 *  image. */
const timeWindow = (): TimeWindow => ({
  frames: { from: 0, to: 9 },
  quantumNs: 100_000,
  cpuClockMs: 0.005,
  refreshMs: 1000 / 60,
  frame: {
    intervalMs: stat(16.7),
    rate: 60,
    shown: 60,
    shownRate: 60,
    cpuMs: stat(1.5, 0.01),
    held: 1,
    refreshes: 1,
    bound: 'pacing',
    waitMs: 7.2,
    toNextRefreshMs: null,
    rateAtNextRefresh: null,
    shares: [{ refreshes: 1, share: 1 }],
    stutters: 0,
  },
  images: [],
  cpu: { encode: stat(0.8, 0.01), diagnostic: stat(0.05, 0.01) },
  gpu: {
    frame: stat(9.5),
    outside: null,
    idleAtMost: null,
    stages: { geometry: { ...stat(9.5), passes: { 'Trillion3D visibility': stat(9.5) } } },
    views: {},
    sampledFrames: 1,
    droppedSamples: 0,
  },
})

/** The view modes the world offers: `overdraw` the engine does not offer, `xray` its session
 *  refuses (the world keeps the mode it had). */
const VIEW_MODES = ['visibility', 'beauty', 'xray', 'overdraw']

/** A world of both instruments, each reader's life counted: `windows` what their reads return;
 *  its view mode and cut's freeze, the frames asked and the sessions it opened (`view`). */
export function instrumentedWorld() {
  const view = { mode: 'beauty', freeze: false, invalidated: 0, sessions: 1 }
  const opened = { time: [] as (TimeOptions | undefined)[], why: 0 }
  const counted = { timeReads: 0, whyReads: 0, timeClosed: 0, whyClosed: 0 }
  const windows: { why: WhyWindow | null; time: TimeWindow } = {
    why: null,
    time: timeWindow(),
  }
  const hooks: ((frame: { metrics: FrameMetrics }) => void)[] = []
  const world: StatsSource = {
    onFrame(hook) {
      hooks.push(hook)
      return () => {}
    },
    invalidate: () => void view.invalidated++,
    diagnostic: {
      get mode() {
        return view.mode
      },
      set mode(next: string) {
        if (next !== 'xray' && next !== 'overdraw') view.mode = next
      },
      modes: VIEW_MODES,
      get freeze() {
        return view.freeze
      },
      set freeze(frozen: boolean) {
        view.freeze = frozen
      },
      get sessions() {
        return view.sessions
      },
      time: {
        open: async (options) => {
          opened.time.push(options)
          return {
            read: () => (counted.timeReads++, windows.time),
            flush: async () => {},
            close: () => void counted.timeClosed++,
          }
        },
      },
      why: {
        open: async () => {
          opened.why++
          return {
            read: () => (counted.whyReads++, windows.why),
            close: () => void counted.whyClosed++,
          }
        },
      },
    },
  }
  // The engine writes its metrics in one object, frame after frame: so does this world.
  const metrics = {} as Record<string, unknown>
  /** One frame drawn, or held still, with `more` of its metrics (its image's stamp, …): by
   *  default an image a refresh of a 60 Hz display after the one before, as the time window's. */
  const frame = (held = false, more: Partial<FrameMetrics> = {}) => {
    for (const key of Object.keys(metrics)) delete metrics[key]
    Object.assign(metrics, {
      cpuFrameMs: 1,
      frameHeld: held,
      rafIntervalMs: 16.7,
      displayRefreshMs: 1000 / 60,
      ...more,
    })
    for (const hook of hooks) hook({ metrics: metrics as unknown as FrameMetrics })
  }
  return { world, opened, counted, windows, frame, view }
}

/** The collector a panel builds over `world`'s frames, every part on, one frame filed. */
export function collectorOver(world: StatsSource, frame: () => void) {
  const parts = statsParts(undefined)
  const filed = fileStats(world, parts)
  frame()
  const collector = collectStats(filed, parts)
  return {
    collector,
    stop() {
      collector.stop()
      filed.stop()
    },
  }
}

/** The microtasks of a reader's opening, run. */
export const opening = () => new Promise(setImmediate)
