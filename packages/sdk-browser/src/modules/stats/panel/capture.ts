import { drawingSize } from '../../../gpu/core/drawingSize.ts'
import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsSource } from '../collect.ts'
import { unprofiledOnFrame } from '../profile.ts'
import { hearImagesShown } from '../../../frame/loop/imageShown.ts'
import { openReaders, recordsOf } from './captureRecords.ts'

/**
 * THE CAPTURE OF A WORLD'S IMAGES WITH THEIR RECORDS, which the snap (`snap.ts`), the series
 * (`series.ts`) and the record (`record.ts`) are made of: the images drawn, each kept in its frame
 * and made in the task that puts it on the canvas (a picture at a definition, a video's frame),
 * each with its record — its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as the
 * world's own readers file them while the capture runs (`captureRecords.ts`) —, then one zip of
 * them (`captureZip.ts`).
 */

/** The definitions a capture is taken at: the height of its pictures, the view's aspect kept, or
 *  the canvas's own (`native`); 720 the default — the picture is there to see, not to read a pixel. */
export const DEFINITIONS = [360, 540, 720, 1080, 1440, 'native'] as const
export type Definition = (typeof DEFINITIONS)[number]
export const DEFAULT_DEFINITION: Definition = 720

/** How a capture tells it runs: the images kept so far, the time since the first, ms. */
export type Progress = (count: number, sinceMs: number) => void

/** A capture of the view over a time: its pictures' definition and how long it runs, ms (`null`
 *  until it is stopped). */
export interface CaptureOptions {
  readonly definition: Definition
  readonly forMs: number | null
}

/** How a capture runs: stopped early by `signal` (refused with its reason, an `AbortError`, when
 *  no image was kept yet), told by `progress` at most every `TELL_EVERY_MS`, and `ended` called
 *  once its images ended — whatever ended them, a failure too —, while what it makes of them is
 *  still being made. */
export interface CaptureRun {
  readonly signal?: AbortSignal
  readonly progress?: Progress
  readonly ended?: () => void
}

/** How long a capture waits for a drawn image before it ends (a stall), and for one of the images
 *  it took as its last on the canvas (`followImages`), ms, counted in steps of `QUIET_STEP_MS`; for
 *  the frame after its last image, and the slots of the images it kept, at most; how often it
 *  tells. */
export const IMAGE_WAIT_MS = 5_000
const QUIET_STEP_MS = 1_000,
  NEXT_FRAME_WAIT_MS = 250,
  TELL_EVERY_MS = 100

/** The size of a picture of `canvas` at `definition`: that height, the aspect it is drawn at kept — a
 *  buffer kept while it moves has another (`drawingSize`) —, never past its own size. */
export function pictureOfCanvas(definition: Definition, canvas: HTMLCanvasElement) {
  const { width, height } = drawingSize(canvas)
  if (definition === 'native' || definition >= height) return { width, height }
  return { width: Math.max(1, Math.round((width * definition) / height)), height: definition }
}

/** What a capture does with a drawn image: keeps it, keeps it as its last, leaves it, or ends
 *  without it. */
type Choice = 'take' | 'last' | 'skip' | 'stop'

/** Where a capture was cut short of what it was asked: the images it kept, the time since the
 *  first, ms, and by what — its `most` (`Cadence`), or no image drawn for `IMAGE_WAIT_MS` (`stall`:
 *  the page hidden, the view held). */
export interface CaptureCut {
  readonly kept: number
  readonly sinceMs: number
  readonly by: 'most' | 'stall'
}

/** A capture's choice of each drawn image, and where it cut the capture short (`cut`). */
type Picker = ((metrics: FrameMetrics, kept: number) => Choice) & {
  readonly cut?: CaptureCut | null
}

/** What a capture keeps: an image every `everyMs` (`0`: every image) for `forMs` (`null` or `0`:
 *  until stopped), `most` at most — past it, it is cut —, none while `busy`. */
export interface Cadence {
  readonly everyMs: number
  readonly forMs: number | null
  readonly most: number
  readonly busy?: () => boolean
}

/** The time of the image `metrics` describe on the world's clock (`imageAtMs`), the page's
 *  without it. */
const clockAt = (metrics: FrameMetrics) => metrics.imageAtMs ?? performance.now()

/** The capture's choice of images on the world's clock (`imageAtMs`, `Cadence`): one every
 *  `everyMs` from the first — on that grid while on time, never two within half a step after a
 *  stall —, while less than `forMs` past the first; cut, said in `cut` (its time the last one
 *  kept's), at `most` kept. */
export function cadence({ everyMs, forMs, most, busy }: Cadence) {
  let first: number | null = null,
    next = -Infinity,
    last = 0
  const pick = (metrics: FrameMetrics, kept: number): Choice => {
    const at = clockAt(metrics)
    first ??= at
    if (forMs && at - first >= forMs) return 'stop'
    if (at < next || busy?.()) return 'skip'
    if (kept >= most) {
      pick.cut = { kept, sinceMs: last - first, by: 'most' }
      return 'stop'
    }
    last = at
    // On the grid while on time; a full step from this image once the grid's next would come
    // within half a step of it (late after a stall): two pictures never closer than half a step.
    const onGrid = next + everyMs
    next = onGrid - at >= everyMs / 2 ? onGrid : at + everyMs
    return 'take'
  }
  pick.cut = null as CaptureCut | null
  return pick
}

/** An image's stamp: its number and its time in the world (`FrameMetrics`). */
export type Stamp = Pick<FrameMetrics, 'image' | 'imageAtMs'>

/** What a capture makes of an image it kept (a picture, a video's frame), once that image is on
 *  the canvas, which holds it then (`followImages`): handed its stamp and the canvas. */
export type Keep<T> = (stamp: Stamp, canvas: HTMLCanvasElement) => T

/** Why an image kept has no picture: it never went on the canvas while the capture ran. */
export const NOT_SHOWN = 'the image never went on the canvas while the capture ran'

/** An image a capture kept: its metrics (a copy: the world writes its own in place, its views'
 *  too), its time (`atMs`, `clockAt`), the canvas's size at it, whether it went on the canvas while
 *  the capture ran (`shown`) and what the capture made of it then (`made`, `Keep`) — `null` where
 *  it never went there (`NOT_SHOWN`): an image drawn after it went first, or the capture ended
 *  before its slot. */
export interface KeptImage<T> {
  readonly metrics: FrameMetrics
  readonly atMs: number
  readonly canvas: { readonly width: number; readonly height: number }
  shown: boolean
  made: T | null
}

/** The image `metrics` describe kept, as `KeptImage` says, nothing made of it yet: its metrics
 *  written as JSON in the frame's task — the least work there, and what its record writes —, read
 *  back once asked. */
function keptImage<T>(metrics: FrameMetrics, canvas: HTMLCanvasElement): KeptImage<T> {
  const text = JSON.stringify(metrics)
  let read: FrameMetrics | undefined
  return {
    get metrics() {
      return (read ??= JSON.parse(text) as FrameMetrics)
    },
    atMs: clockAt(metrics),
    canvas: pictureOfCanvas('native', canvas),
    shown: false,
    made: null,
  }
}

/** What a capture does with each image it keeps: `kept`, in the frame's task, its metrics fresh
 *  (its records asked, its progress told); `keep` once it is on the canvas; `forgot`, with the
 *  number of one let go, which can no longer go there (its records asked no more). */
interface Keeper<T> {
  readonly kept: (metrics: FrameMetrics) => void
  readonly keep: Keep<T>
  readonly forgot: (image: number) => void
}

/**
 * The images `world` draws while `pick` takes them, each kept (`KeptImage`, `kept`) in its frame's
 * task and made by `keep` in the task that puts it on the canvas, the canvas holding it then: its
 * frame's own where it went there with its frame, else its slot's, a tick or more on, the loop
 * telling it (`../../../frame/loop/imageShown.ts`) — the image its metrics describe either way,
 * never the one before it nor the blank read of a task that put none there. One a frame drawn after
 * it went on the canvas before is made nothing. A held frame presents none and is not offered.
 * Ends when `pick` says so (`'stop'`), or at the frame after the last one kept (`'last'`, `signal`
 * aborted: that frame makes the last row whole), once every image kept is on the canvas — within
 * `NEXT_FRAME_WAIT_MS`, else without what did not come —, or with what was kept once no image came
 * for `IMAGE_WAIT_MS` (`stalled`); refused when none was kept (stopped: `signal`'s reason; else
 * `CAPTURE_NO_IMAGE`), with no canvas, or as `keep` throws. While none of the images kept went on
 * the canvas, one `pick` took as its last (`'last'`, `retakes`) is not the last: the next image
 * drawn is offered to `pick` again — the frame after it, or the first after its wait —, for
 * `IMAGE_WAIT_MS` at most, the capture then ending with no image shown. Taken again, it keeps of
 * the images before it the one alone that may still go on the canvas (`keepNewest`).
 */
function followImages<T>(
  world: StatsSource,
  pick: Picker,
  { kept: told, keep, forgot }: Keeper<T>,
  signal?: AbortSignal,
): Promise<Followed<T>> {
  const { canvas } = world
  if (!canvas) return Promise.reject(new Error('CAPTURE_NO_CANVAS: the world shows no canvas'))
  return new Promise((resolve, reject) => {
    const kept: KeptImage<T>[] = []
    const run: Run = { done: false, ending: 0, asLast: false, nextFrame: undefined }
    const finish = (how: 'ended' | 'stalled' | { error: unknown }) => {
      if (run.done) return
      run.done = true
      stop()
      maker.stop()
      watcher.stop()
      clearTimeout(run.nextFrame)
      signal?.removeEventListener('abort', aborted)
      settleCapture(how, kept, signal, resolve, reject)
    }
    // Taken as the last, while no image kept went on the canvas: the next image is taken too.
    const retakes = () => run.asLast && !maker.shown()
    const again = () => {
      run.ending = 0
      world.invalidate?.()
    }
    // Ended once the frame after the last one kept came and none waits for its slot: that frame
    // is offered again instead while none went on the canvas (the hook), never past it.
    const settle = () => void (run.ending === 2 && !maker.waits() && finish('ended'))
    const maker = madeOnCanvas(canvas, keep, (error) => finish({ error }), settle)
    // The frame after the last one kept, waited for `NEXT_FRAME_WAIT_MS`; none on the canvas then,
    // the next image drawn is taken.
    const lapsed = () => (retakes() ? again() : finish('ended'))
    const last = () => awaitFrameAfter(run, world, lapsed)
    const aborted = () => ((run.asLast = false), kept.length ? last() : finish('ended'))
    const watcher = watchImages(retakes, finish)
    const stop = unprofiledOnFrame(world)(({ metrics }) => {
      if (run.ending) {
        if (!retakes()) return ((run.ending = 2), settle())
        run.ending = 0
      }
      if (metrics.frameHeld || HELD_FRAME_VERDICTS.has(metrics.frameVerdict!)) return
      watcher.drawn()
      const asked = pick(metrics, kept.length)
      if (asked === 'stop') return ((run.asLast = false), last(), (run.ending = 2), settle())
      if (asked === 'skip') return
      if (retakes()) keepNewest(kept, maker.newestWaiting(), forgot)
      keepImage(kept, metrics, canvas, told, maker)
      if (asked !== 'last') return
      run.asLast = true
      last()
    })
    if (signal?.aborted) return aborted()
    signal?.addEventListener('abort', aborted)
    world.invalidate?.()
  })
}

/** What a capture's images end as (`followImages`): those it kept, and whether no image came for
 *  `IMAGE_WAIT_MS` (`stalled`). */
type Followed<T> = { kept: KeptImage<T>[]; stalled: boolean }

/** How a capture's run stands (`followImages`): `ending`, 0 while it runs, 1 once its last image
 *  is kept, 2 from the frame after; `asLast`, that image was taken as the last (`'last'`), not
 *  ended by a stop or the signal; `nextFrame`, the wait for the frame after it. */
interface Run {
  done: boolean
  ending: number
  asLast: boolean
  nextFrame: ReturnType<typeof setTimeout> | undefined
}

/** How a capture settles once its images ended (`how`): refused with the error that ended them;
 *  else with the images `kept` and whether it stalled; none kept, refused with `signal`'s reason
 *  where it stopped them, else as no image drawn. */
function settleCapture<T>(
  how: 'ended' | 'stalled' | { error: unknown },
  kept: KeptImage<T>[],
  signal: AbortSignal | undefined,
  resolve: (followed: Followed<T>) => void,
  reject: (reason: unknown) => void,
) {
  if (typeof how === 'object') reject(how.error)
  else if (kept.length) resolve({ kept, stalled: how === 'stalled' })
  else if (signal?.aborted) reject(signal.reason)
  else reject(new Error(`CAPTURE_NO_IMAGE: no image drawn in ${IMAGE_WAIT_MS / 1000} s`))
}

/** The frame after the last image `run` kept, asked of `world` and waited for `NEXT_FRAME_WAIT_MS`
 *  (`lapsed` then): once, and never past the run's end. */
function awaitFrameAfter(run: Run, world: StatsSource, lapsed: () => void) {
  if (run.ending || run.done) return
  run.ending = 1
  clearTimeout(run.nextFrame)
  run.nextFrame = setTimeout(lapsed, NEXT_FRAME_WAIT_MS)
  world.invalidate?.()
}

/** The watch over a capture's images, every `QUIET_STEP_MS`: `finish`ed as stalled once none was
 *  drawn (`drawn`) for `IMAGE_WAIT_MS`, and ended once images drawn and taken went none on the
 *  canvas (`retakes`) for as long. */
function watchImages(retakes: () => boolean, finish: (how: 'ended' | 'stalled') => void) {
  let quiet = 0,
    unshown = 0
  const watch = setInterval(() => {
    if (++quiet * QUIET_STEP_MS >= IMAGE_WAIT_MS) return finish('stalled')
    // Images drawn and taken, none of them on the canvas: ended without one at that bound.
    if (retakes() && ++unshown * QUIET_STEP_MS >= IMAGE_WAIT_MS) finish('ended')
  }, QUIET_STEP_MS)
  return { drawn: () => void (quiet = 0), stop: () => clearInterval(watch) }
}

/** Taken again, none shown: of the images `kept`, the newest still waiting for its slot (`held`)
 *  alone may go on the canvas — the loop owes one image at most beside the one it draws
 *  (`../../../frame/loop/slot.ts`) —; the others are let go, with their records (`forgot`). */
function keepNewest<T>(
  kept: KeptImage<T>[],
  held: KeptImage<T> | undefined,
  forgot: (image: number) => void,
) {
  for (const one of kept) if (one !== held) forgot(one.metrics.image!)
  kept.length = 0
  if (held) kept.push(held)
}

/** The image `metrics` describe kept behind `kept` (`keptImage`), `told` of it, and made once it is
 *  on `canvas` (`maker`). */
function keepImage<T>(
  kept: KeptImage<T>[],
  metrics: FrameMetrics,
  canvas: HTMLCanvasElement,
  told: (metrics: FrameMetrics) => void,
  maker: ReturnType<typeof madeOnCanvas<T>>,
) {
  const one = keptImage<T>(metrics, canvas)
  kept.push(one)
  told(metrics)
  maker.take(one, metrics)
}

/**
 * What makes each image a capture keeps (`keep`) once it is on `canvas` (`followImages`): at once,
 * in its frame's task, where it went there with its frame (`take`); else held for its slot, where
 * the loop puts it, as it tells it (`../../../frame/loop/imageShown.ts`) — one a frame drawn after
 * it went there before is made nothing —, `heard` told after each; `failed` as `keep` throws, never
 * the loop's tick it runs in. `waits`: whether one kept still waits for its slot; `shown`, whether
 * one went on the canvas, made.
 */
function madeOnCanvas<T>(
  canvas: HTMLCanvasElement,
  keep: Keep<T>,
  failed: (error: unknown) => void,
  heard: () => void,
) {
  const waiting: [KeptImage<T>, Stamp][] = []
  let shown = false
  const make = (one: KeptImage<T>, stamp: Stamp) => {
    try {
      one.made = keep(stamp, canvas)
      one.shown = shown = true
    } catch (error) {
      // The capture ends on it: nothing more is made.
      waiting.length = 0
      failed(error)
    }
  }
  const slots = hearImagesShown(canvas, (image) => {
    // The images held for their slot up to `image`, in order: its own is on the canvas now; one
    // before it never went there, a frame drawn after it put on first.
    while (waiting.length > 0 && waiting[0][1].image! <= image) {
      const [one, stamp] = waiting.shift()!
      if (stamp.image === image) make(one, stamp)
    }
    heard()
  })
  return {
    /** `one`, kept in the frame `metrics` describe: made now, or at its slot (a copy of its
     *  stamp kept: the world writes its metrics in place). */
    take(one: KeptImage<T>, metrics: FrameMetrics) {
      const { image } = metrics
      if (image != null && slots.waits(image))
        waiting.push([one, { image, imageAtMs: metrics.imageAtMs }])
      else make(one, metrics)
    },
    waits: () => waiting.length > 0,
    shown: () => shown,
    /** The images waiting for their slot but the newest let go, none of them made; the newest, if
     *  one waits. */
    newestWaiting() {
      waiting.splice(0, waiting.length - 1)
      return waiting[0]?.[0]
    },
    stop: slots.stop,
  }
}

/** `progress` told of each image kept (`kept`), at most every `TELL_EVERY_MS` of the world's
 *  clock (the first always), and of the last once the images ended (`ended`): the count kept,
 *  the time since the first. */
function telling(progress: Progress | undefined) {
  let first: number | null = null,
    at = 0,
    told = -Infinity,
    count = 0,
    toldCount = 0
  const tell = () => {
    told = at
    toldCount = count
    progress?.(count, at - first!)
  }
  return {
    kept(metrics: FrameMetrics) {
      at = clockAt(metrics)
      first ??= at
      count++
      if (at - told >= TELL_EVERY_MS || count === 1) tell()
    },
    ended: () => void (count > toldCount && tell()),
  }
}

/** The time from the first image `taken` to the last, ms. */
const spanOf = (taken: readonly KeptImage<unknown>[]) => taken.at(-1)!.atMs - taken[0].atMs

/**
 * The images `world` draws while `pick` takes them, each made by `keep` in the task that puts it on
 * the canvas (`followImages`), with the records of each (`recordsOf`), and where it was cut
 * (`pick`'s cut, or the stall): the world's readers open only until the records are in, never
 * while what the capture makes of them is still being made; run as `CaptureRun` says.
 */
export async function capture<T>(
  world: StatsSource,
  pick: Picker,
  keep: Keep<T>,
  { signal, progress, ended }: CaptureRun = {},
) {
  const readers = await openReaders(world).catch((error) => {
    ended?.()
    throw error
  })
  try {
    const tell = telling(progress)
    const kept = (metrics: FrameMetrics) => (readers.want(metrics), tell.kept(metrics))
    const { kept: taken, stalled } = await followImages(
      world,
      pick,
      { kept, keep, forgot: readers.forget },
      signal,
    ).finally(() => (tell.ended(), ended?.()))
    const stall = stalled && { kept: taken.length, sinceMs: spanOf(taken), by: 'stall' as const }
    const cut: CaptureCut | null = pick.cut ?? (stall || null)
    return { taken, cut, records: await recordsOf(readers, taken) }
  } finally {
    readers.close()
  }
}
export type Captured<T> = Awaited<ReturnType<typeof capture<T>>>
