import type { FrameVerdict } from '../contracts/metrics.ts'

/**
 * A time over a window, ms: `n` values, their mean, median and 95th percentile (nearest rank, the
 * lower middle value of an even count: `summaryOf`), the highest, and `boundMs`, how far each value
 * may stand from the truth by the clock that read it (the timer's quantum or the CPU clock's
 * resolution, once per difference it sums). `null` where no value was measured, never 0.
 */
export interface TimeStat {
  /** The number of values the window measured. */
  readonly n: number
  /** The mean of the values, ms. */
  readonly mean: number
  /** The median of the values, ms. */
  readonly p50: number
  /** The 95th percentile of the values, ms. */
  readonly p95: number
  /** The highest value, ms. */
  readonly max: number
  /** How far each value may stand from the truth, ms, by the clock that read it. */
  readonly boundMs: number
}

/** `value` when it is a finite number, `null` otherwise: unmeasured. */
export const finiteOrNull = (value: number | null | undefined) =>
  value !== null && value !== undefined && Number.isFinite(value) ? value : null

/** What set an image's interval: the `gpu` or the `cpu`, busy past the refreshes before its last;
 *  the `display`, an image every refresh, its own rate; else what the loop counted leaving the
 *  most refreshes out over a window (`TimeWindow.cadence`): the frame `pace`'s interval (its rule
 *  in `cadence.pace.refusal`), the `drain` of the device after an image shown late, the device
 *  `saturated` with two images, the page's frame `cap`, the `browser` giving no tick. */
export type FrameBound =
  'gpu' | 'cpu' | 'display' | 'pace' | 'drain' | 'saturated' | 'cap' | 'browser'

/** An image's interval, explained (`explainFrame`). */
export interface FrameExplained {
  /** Whole display refreshes the image stayed on screen: its interval over the refresh, rounded,
   *  at least 1; `null` without either. */
  readonly refreshes: number | null
  /** What set the refreshes; `null` for an image not drawn, or when the times measured cannot
   *  tell: one of the two processors unmeasured and the other inside the refreshes, or both inside
   *  them with nothing counted of what left the refreshes out — an image alone carries no count,
   *  a window does (`TimeWindow.cadence`). With the refreshes unknown, what passes one refresh. */
  readonly bound: FrameBound | null
  /** The interval less the busier processor, ms: a difference, not a measure of waiting — it holds
   *  every refresh the loop left out, a submit held for its slot, the device's idle. The CPU and
   *  GPU run overlapped, so only the larger of the two counts; never their sum. Negative when the
   *  GPU work of the image ran past its interval, over the next one's. */
  readonly waitMs: number | null
  /** The time the bound processor must give up for the image to land one refresh sooner, ms:
   *  its time less the refreshes before its last; `null` at one refresh, or when the bound is no
   *  processor. */
  readonly toNextRefreshMs: number | null
}

/** What `explainFrame` reads of an image, ms, `null` unmeasured: and `besideMs`, what the device
 *  ran beside the image over its frame — the work outside the images (`TimeImage.outsideMs`) —,
 *  which the GPU's hold counts with the image's own (`boundOf`). */
interface FrameTimes {
  readonly intervalMs: number | null
  readonly refreshMs: number | null
  readonly cpuMs: number | null
  readonly gpuMs: number | null
  readonly besideMs?: number | null
  readonly held: boolean
}

/** Whole refreshes in `intervalMs`, at least 1; `null` without either. */
function refreshesOf(intervalMs: number | null, refreshMs: number | null) {
  const interval = finiteOrNull(intervalMs),
    refresh = finiteOrNull(refreshMs)
  return interval !== null && refresh !== null && refresh > 0
    ? Math.max(1, Math.round(interval / refresh))
    : null
}

/** `intervalMs` less the busier of `cpuMs` and `gpuMs` (run overlapped, never added); `null`
 *  without the interval or either time. */
function waitOf(intervalMs: number | null, cpuMs: number | null, gpuMs: number | null) {
  const interval = finiteOrNull(intervalMs),
    busy = Math.max(finiteOrNull(cpuMs) ?? -Infinity, finiteOrNull(gpuMs) ?? -Infinity)
  return interval !== null && busy > -Infinity ? interval - busy : null
}

/** The processor whose time passes `floorMs`, the GPU first on a tie; `null` when neither does —
 *  what left the refreshes out is then counted, never read off the two times (`TimeWindow.cadence`)
 *  —, or when one is unmeasured and the other does not (it might). */
function boundOver(cpu: number | null, gpu: number | null, floorMs: number): FrameBound | null {
  if (gpu !== null && gpu > floorMs && (cpu === null || gpu >= cpu)) return 'gpu'
  if (cpu !== null && cpu > floorMs && (gpu === null || cpu > gpu)) return 'cpu'
  return null
}

/** What held `refreshes` refreshes of `refreshMs` (`boundOver`; one refresh, the display) and what
 *  it must give up for one fewer. With the refreshes unknown (no interval measured yet), the floor
 *  is one refresh, the budget: a processor past it bounds the frame all the same, and the saving
 *  is unknown. The GPU's time is all the device ran over the frame: the image's and what it ran
 *  beside it (`besideMs`, unread none) — 31.5 ms of image and 6.9 of work outside the images pass
 *  four refreshes at 120 Hz, which the image alone does not. */
function boundOf(
  refreshes: number | null,
  refreshMs: number | null,
  cpuMs: number | null,
  gpuMs: number | null,
  besideMs: number | null,
) {
  const refresh = finiteOrNull(refreshMs)
  if (refresh === null) return { bound: null, toNextRefreshMs: null }
  if (refreshes === 1) return { bound: 'display' as const, toNextRefreshMs: null }
  const floorMs = refreshes === null ? refresh : (refreshes - 1) * refresh,
    cpu = finiteOrNull(cpuMs),
    image = finiteOrNull(gpuMs),
    gpu = image === null ? null : image + (finiteOrNull(besideMs) ?? 0)
  const bound = boundOver(cpu, gpu, floorMs)
  const busy = bound === 'gpu' ? gpu : bound === 'cpu' ? cpu : null
  return {
    bound,
    toNextRefreshMs: busy === null || refreshes === null ? null : busy - floorMs,
  }
}

/**
 * An image's interval decomposed: `intervalMs` = `refreshes` × `refreshMs` on the display's grid;
 * the busier processor (`cpuMs` or `gpuMs`, run overlapped, never added) sets them when it passes
 * the refreshes before its last (`bound`), and `toNextRefreshMs` is what it must give up for one
 * fewer; `waitMs` is the interval it leaves. A GPU of 16.93 ms on a 8.33 ms refresh takes 3
 * refreshes (25 ms, 40 i/s): 0.26 ms less lands it in 2 (60 i/s). An image not drawn (`held`) is
 * bound by nothing.
 */
export function explainFrame(times: FrameTimes): FrameExplained {
  const { intervalMs, refreshMs, cpuMs, gpuMs } = times
  const refreshes = refreshesOf(intervalMs, refreshMs)
  if (times.held) return { refreshes, bound: null, waitMs: null, toNextRefreshMs: null }
  return {
    refreshes,
    waitMs: waitOf(intervalMs, cpuMs, gpuMs),
    ...boundOf(refreshes, refreshMs, cpuMs, gpuMs, times.besideMs ?? null),
  }
}

/** The window of images, the frame's interval explained (`TimeWindow.frame`). */
export interface FrameWindow extends FrameExplained {
  /** The drawn images' intervals, ms: their mean, median and 95th percentile, as said. */
  readonly intervalMs: TimeStat | null
  /** The mean interval less the busier processor's mean, ms: the frame, the CPU and the GPU said
   *  by one statistic add up (`intervalMs.mean` = the larger of the two means + `waitMs`). A
   *  difference: what spaced the images is counted apart (`TimeWindow.cadence`). */
  readonly waitMs: number | null
  /** Images a second: 1000 over the mean interval, never over its median. */
  readonly rate: number | null
  /** The frame's main-thread time (`FrameMetrics.cpuFrameMs`). */
  readonly cpuMs: TimeStat | null
  /** Frames that drew no image (a held verdict), left out of the intervals. */
  readonly held: number
  /** Images a second one refresh sooner: what `toNextRefreshMs` buys; `null` with it. */
  readonly rateAtNextRefresh: number | null
  /** The share of drawn images at each refresh count: a mean rate between two counts is a mix. */
  readonly shares: readonly { readonly refreshes: number; readonly share: number }[]
  /** Intervals past 50 ms and twice the median (`stuttersOf`). */
  readonly stutters: number | null
}

/** The stage of a pass no declaration names (`GpuTimeWindow.stages`). */
export const UNCLASSIFIED = 'unclassified'

/** A stage's time over the window: its passes' own shares summed per image, and each of its
 *  passes', by label. */
export type GpuStageTime = TimeStat & {
  /** The time of each of the stage's passes over the window, by pass label. */
  readonly passes: Readonly<Record<string, TimeStat>>
}

/** The GPU's time over the window (`TimeWindow.gpu`). */
export interface GpuTimeWindow {
  /** The time the main image's submissions cover (`FrameMetrics.gpuFrameMs`). */
  readonly frame: TimeStat | null
  /** The time of the passes of the work submitted outside the images, per round sampled (a main
   *  frame each): a round with no work reads 0, one of copies alone is unread, so it is a lower bound
   *  of that work by its copies: WebGPU times passes, nothing else. */
  readonly outside: TimeStat | null
  /** The device's idle before a main image, at most (`FrameMetrics.gpuIdleMs`): the gap from the
   *  image before, less the work the session timed in it (its work outside the images, its views
   *  beside the main one); work nobody timed may have run in it — another session on the device,
   *  the queue's writes and copies, an image or a round not sampled —, and counts as idle. ± one
   *  quantum on what is measured, and one more per span taken off. */
  readonly idleAtMost: TimeStat | null
  /** Each stage of the main images and, under `outside`, of the work outside them: its own
   *  shares summed per image, and its passes; `unclassified` for labels no declaration names. A
   *  stage an image ran with a pass unmeasured leaves that image out. */
  readonly stages: Readonly<Record<string, GpuStageTime>>
  /** Each view drawn beside the main one, by its role and its index among the views of that
   *  role (`pageView 0`, `planarReflection 0`): its images' GPU time, ± one quantum per
   *  submission. */
  readonly views: Readonly<Record<string, TimeStat>>
  /** The main images the timer opened for a sample over the window's frames, and the samples
   *  given up unread — those images', counted from the frame before the first (from the first
   *  itself when the record no longer holds it, or a reader's first read), and the rounds of the
   *  work outside the images given up —; `null` across two sessions. */
  readonly sampledFrames: number | null
  /** The samples given up unread, counted as `sampledFrames` says; `null` across two sessions. */
  readonly droppedSamples: number | null
}

/** One frame of the window, its main image explained: ms, `null` unmeasured. */
export interface TimeImage extends FrameExplained {
  /** The main image's number in its session (`frame` of `gpuPassMs`). */
  readonly frame: number
  /** The same image's number in the world, which no session restarts (`FrameMetrics.image`). */
  readonly image: number
  /** Its time since the world started, whole ms (`FrameMetrics.imageAtMs`). */
  readonly atMs: number
  /** What became of it (`FrameMetrics.frameVerdict`): a held verdict drew none. */
  readonly verdict: FrameVerdict
  /** The time it stayed on screen: to the next frame's rAF timestamp, which a read waits for. */
  readonly intervalMs: number | null
  /** The frame's main-thread time, ms; `null` unmeasured. */
  readonly cpuMs: number | null
  /** Its GPU time, and the passes submitted outside the images during its frame; `null` untimed or
   *  copies alone. */
  readonly gpuMs: number | null
  /** The GPU time of the passes submitted outside the images in its frame, ms; `null` untimed. */
  readonly outsideMs: number | null
}

/** What `world.diagnostic.time` reads (`TimeHandle.read`): the frames since the last read. */
export interface TimeWindow {
  /** The record's own numbers of the frames read, across sessions; `null` for none. */
  readonly frames: { readonly from: number; readonly to: number } | null
  /** The GPU timer's grid, ns: 100000 where the browser rounds timestamps to 100 µs; `null`
   *  before a timestamp pair came back. */
  readonly quantumNs: number | null
  /** The CPU clock's resolution, ms: 0.005 cross-origin isolated, 0.1 otherwise. */
  readonly cpuClockMs: number
  /** The display's refresh, ms, at the last frame; `null` before it is known. */
  readonly refreshMs: number | null
  /** The frame time the loop aimed its images at, ms, at the last frame: the page's frame cap
   *  interval or the render scale's aim — the best whole divisor of the refresh its floor holds, 30
   *  images a second at least —, the slower, the refresh where neither spans more; `null` before
   *  the refresh is known. */
  readonly budgetMs: number | null
  /** The frame's interval over the window, with its refresh count and what bounds it. */
  readonly frame: FrameWindow
  /** Each frame's main image, the last 512 of the window, oldest first: the frame last filed
   *  waits for the next read, which brings its interval, and so does a frame of any session whose
   *  GPU samples are still in flight, with every frame after it — each frame is read once, its
   *  times whole. */
  readonly images: readonly TimeImage[]
  /** Each CPU stage's bounds summed per drawn image (`world.cpuSteps`), and `diagnostic`: the
   *  instrument's own main-thread time per frame (filing the rows and samples, the reads), ± one
   *  clock step per difference a frame summed, the most of the window's. */
  readonly cpu: Readonly<Record<string, TimeStat>>
  /** The GPU's time over the window (`GpuTimeWindow`). */
  readonly gpu: GpuTimeWindow
  /** What spaced the main view's images over the window, counted by the loop at each display tick
   *  and read as differences of its running totals, so a window holds its own frames' ticks;
   *  `null` across two sessions, or with no count filed. */
  readonly cadence: {
    /** The display ticks the main view's loop read, a capture's left out. */
    readonly ticks: number
    /** The refreshes the browser gave no tick for: a gap of `n` refreshes between two ticks counts
     *  `n − 1` — the main thread busy past a refresh, a browser that slowed the page. */
    readonly missed: number
    /** The window's frames that drew their image; those that held it are `frame.held`. */
    readonly drawn: number
    /** The ticks the loop left out, by what left each out, in the order the loop asks: `drain`,
     *  waiting for the device to run out after an image shown a refresh late; `saturated`, the
     *  device running two of the loop's images; `pace`, the frame pace's interval; `cap`, the
     *  page's frame cap. `measuring`: held, nothing drawn, while the display's refresh is measured. */
    readonly leftOut: {
      readonly drain: number
      readonly saturated: number
      readonly pace: number
      readonly cap: number
      readonly measuring: number
    }
    /** The frames that held their image's submit for its slot, a refresh at most. */
    readonly heldSubmits: number
    /** The mean time a submit was held, ms, from where the frame would have sent it to its send;
     *  `null` none timed. */
    readonly heldSubmitMs: number | null
    /** The time from a main image's submit to the device's work-done answer, ms; `null` none
     *  landed before its frame was read. */
    readonly answerMs: TimeStat | null
    /** How late that answer came after the image's GPU work ended, at most, ms: its time less the
     *  image's GPU time, over the images the timer sampled that began on an idle device (an idle
     *  before them above 0: nothing of the device's ran ahead of them), so the submit's own way to
     *  the device is in it; `null` without such an image. */
    readonly answerLateMs: TimeStat | null
    /** The device's own time between two main images beyond their timed passes, ms — their
     *  presents, the queue's writes and copies, the work outside the images, timed by a reader or
     *  not —: the gap from an image's last timestamp to the next one's first, where the next was
     *  queued behind it (its submit came sooner after the image's than that image ran), so the gap
     *  is no wait for the CPU, the views drawn beside the main image left out of it; `null` with no
     *  such pair sampled. Never the answer's way back. */
    readonly untimedMs: TimeStat | null
    /** The frame pace at the window's last frame; `null` with none filed. */
    readonly pace: {
      /** The refreshes between two frames' begins on average at the last frame, and the least and
       *  most over the window's frames: 1 is every refresh, unpaced. */
      readonly spacing: number
      readonly spacingLow: number
      readonly spacingHigh: number
      /** The refreshes each image is shown after its frame began. */
      readonly delay: number
      /** The share of the pace's own window's frames (its last two seconds) begun half a refresh
       *  or more past its interval; `null` before one. */
      readonly lateShare: number | null
      /** Whether its images go on the canvas at their slot (no view placed over it), and whether
       *  the main view's is the only image the loop draws: both, a frame may hold its submit. */
      readonly slotted: boolean
      readonly alone: boolean
      /** What it sized its schedule on, ms: the GPU's mean and high, the main thread's mean and
       *  high — a high the highest but one of its window —, the frames' mean work (the larger of
       *  the two a frame), and `untimed`, the median of the last 31 `untimedMs` read (five at
       *  least) beside the work as it stands — dropped once the GPU mean moved past its spread —,
       *  which a whole spacing's give is weighed on where it passes an image's present (0.25 ms);
       *  `null` unread, the present alone weighed; and `between`, the median of the last 31 rounds
       *  of the work the session submits outside its images (five at least), timed at the
       *  engine's own cadence whether a reader is open or not, weighed with an image's present
       *  where it passes `untimed`; `null` unread. */
      readonly reading: {
        readonly gpuMean: number
        readonly gpu: number
        readonly cpuMean: number
        readonly cpu: number
        readonly work: number
        readonly untimed: number | null
        readonly between: number | null
      }
      /** Why it shows no schedule of one refresh fewer an image (`refreshes`), at the latest
       *  delay that could show it (`delay`), read on `reading` by the pace's own law: `mean`, the
       *  frames' mean work and the margin pass those refreshes; `script`, the main thread's mean
       *  does; `serial`, one frame's CPU then GPU, read high, in series, its late start and the
       *  margin pass the delay's refreshes; `chained`, the GPU of `frames` frames in a row, read
       *  high, and its margin pass their refreshes and the room the first left; else it holds them
       *  and the pace keeps its own: `late`, frames of its window came late (`lateShare`), it
       *  never speeds up while one does; `kept`, the schedule in force kept within its band till
       *  its costs read neither a rise nor a fall for its window. `needMs` passes `haveMs`, both
       *  `null` for `late` and `kept`; `frames` `null` but for `chained`. `null` at every
       *  refresh. */
      readonly refusal: {
        readonly rule: 'mean' | 'script' | 'serial' | 'chained' | 'late' | 'kept'
        readonly refreshes: number
        readonly delay: number
        readonly frames: number | null
        readonly needMs: number | null
        readonly haveMs: number | null
      } | null
    } | null
  } | null
}

/** What a reader of `world.diagnostic.time` asks: `every`, the images between two GPU samples
 *  (1, the default, times every image; the timer samples at the smallest asked), and `drawStill`. */
export interface TimeOptions {
  /** How many images lie between two GPU samples: 1, the default, times every image. */
  readonly every?: number
  /**
   * A measurement mode: while this reader is open, every image a view of the world's sessions
   * would hold still is drawn again instead, as when the view settles, so the reader times what
   * drawing the pose costs. Each image drawn so is a new TAA sample, the noise turned: never the
   * held image to the bit. Its verdict is the hold's rule for a drawn image, its reason `forced`
   * (`FrameMetrics.drawnBecause`, `world.diagnostic.why`); an image the hold draws for its own
   * reason (the camera moved) keeps it, a frame the device still answers for stays held, and a
   * capture is never forced. The last such reader closed, the view settles by the hold's own rule
   * to the noise's final image, as a view never measured, and is held on it. Close it: one dropped
   * without `close()` forces until it is collected. `false` by default: the frames are drawn and
   * held as with no reader.
   */
  readonly drawStill?: boolean
}

/** A reader of the frame's time (`world.diagnostic.time.open()`): `read` the frames since it
 *  opened or last read whose GPU samples have all landed (`null` once closed), the others left for
 *  a later read; `flush` resolves once every sample in flight has landed, so a read after it holds
 *  every frame but the last; `close` it. */
export interface TimeHandle {
  /** The frames since the handle opened or last read whose GPU samples have all landed. */
  read(): TimeWindow | null
  /** Resolves once every GPU sample in flight has landed, so a later `read` holds every frame but
   *  the last. */
  flush(): Promise<void>
  /** Closes the handle; a `read` after it returns `null`. */
  close(): void
}
