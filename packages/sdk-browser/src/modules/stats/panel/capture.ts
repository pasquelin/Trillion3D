import { drawingSize } from '../../../gpu/core/drawingSize.ts'
import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsSource } from '../collect.ts'
import { unprofiledOnFrame } from '../profile.ts'
import { openReaders, recordsOf } from './captureRecords.ts'

/**
 * THE CAPTURE OF A WORLD'S IMAGES WITH THEIR RECORDS, which the snap (`snap.ts`), the series
 * (`series.ts`) and the record (`record.ts`) are made of: the images drawn, each kept in the frame
 * that presents it (a picture at a definition, a video's frame), each with its record — its stamp
 * (`#image · mm:ss.mmm`), its metrics, its time and why as the world's own readers file them while
 * the capture runs (`captureRecords.ts`) —, then one zip of them (`captureZip.ts`).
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

/** How long a capture waits for a drawn image before it ends (a stall), ms, counted in steps of
 *  `QUIET_STEP_MS`; for the frame after its last image at most (`followImages`); how often it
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
type Pick = 'take' | 'last' | 'skip' | 'stop'

/** Where a capture was cut short of what it was asked: the images it kept, the time since the
 *  first, ms, and by what — its `most` (`Cadence`), or no image drawn for `IMAGE_WAIT_MS` (`stall`:
 *  the page hidden, the view held). */
export interface CaptureCut {
  readonly kept: number
  readonly sinceMs: number
  readonly by: 'most' | 'stall'
}

/** A capture's choice of each drawn image, and where it cut the capture short (`cut`). */
type Picker = ((metrics: FrameMetrics, kept: number) => Pick) & {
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
  const pick = (metrics: FrameMetrics, kept: number): Pick => {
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

/** An image a capture kept: its metrics (a copy: the world writes its own in place, its views'
 *  too), its time (`atMs`, `clockAt`), the canvas's size at it, and what the capture made of it
 *  (`made`). */
export interface KeptImage<T> {
  readonly metrics: FrameMetrics
  readonly atMs: number
  readonly canvas: { readonly width: number; readonly height: number }
  readonly made: T
}

/** The image `metrics` describe kept, as `KeptImage` says: its metrics written as JSON in the
 *  frame's task — the least work there, and what its record writes —, read back once asked. */
function keptImage<T>(metrics: FrameMetrics, canvas: HTMLCanvasElement, made: T): KeptImage<T> {
  const text = JSON.stringify(metrics)
  let read: FrameMetrics | undefined
  return {
    get metrics() {
      return (read ??= JSON.parse(text) as FrameMetrics)
    },
    atMs: clockAt(metrics),
    canvas: pictureOfCanvas('native', canvas),
    made,
  }
}

/**
 * The images `world` draws while `pick` takes them, each kept (`KeptImage`) and made by `keep` in
 * the frame's own task — the image of that exact frame, the one its metrics describe, still on the
 * canvas —; a held frame presents none and is not offered. Ends when `pick` says so, at the frame
 * after the last one kept (`'last'`, `signal` aborted: that frame makes the last row whole; within
 * `NEXT_FRAME_WAIT_MS`, else without it), or with what was kept once no image came for
 * `IMAGE_WAIT_MS` (`stalled`); refused when none was kept
 * (stopped: `signal`'s reason; else `CAPTURE_NO_IMAGE`), with no canvas, or as `keep` throws.
 */
function followImages<T>(
  world: StatsSource,
  pick: Picker,
  keep: (metrics: FrameMetrics, canvas: HTMLCanvasElement) => T,
  signal?: AbortSignal,
): Promise<{ kept: KeptImage<T>[]; stalled: boolean }> {
  const { canvas } = world
  if (!canvas) return Promise.reject(new Error('CAPTURE_NO_CANVAS: the world shows no canvas'))
  return new Promise((resolve, reject) => {
    const kept: KeptImage<T>[] = []
    let ending = false,
      quiet = 0,
      nextFrame: ReturnType<typeof setTimeout> | undefined
    const finish = (how: 'ended' | 'stalled' | { error: unknown }) => {
      stop()
      clearInterval(watch)
      clearTimeout(nextFrame)
      signal?.removeEventListener('abort', aborted)
      if (typeof how === 'object') reject(how.error)
      else if (kept.length) resolve({ kept, stalled: how === 'stalled' })
      else if (signal?.aborted) reject(signal.reason)
      else reject(new Error(`CAPTURE_NO_IMAGE: no image drawn in ${IMAGE_WAIT_MS / 1000} s`))
    }
    const last = () => {
      if (ending) return
      ending = true
      nextFrame = setTimeout(() => finish('ended'), NEXT_FRAME_WAIT_MS)
      world.invalidate?.()
    }
    const aborted = () => (kept.length ? last() : finish('ended'))
    const watch = setInterval(() => {
      if (++quiet * QUIET_STEP_MS >= IMAGE_WAIT_MS) finish('stalled')
    }, QUIET_STEP_MS)
    const stop = unprofiledOnFrame(world)(({ metrics }) => {
      if (ending) return finish('ended')
      if (metrics.frameHeld || HELD_FRAME_VERDICTS.has(metrics.frameVerdict!)) return
      quiet = 0
      const asked = pick(metrics, kept.length)
      if (asked === 'stop') return finish('ended')
      if (asked === 'skip') return
      try {
        kept.push(keptImage(metrics, canvas, keep(metrics, canvas)))
      } catch (error) {
        return finish({ error })
      }
      if (asked === 'last') last()
    })
    if (signal?.aborted) return aborted()
    signal?.addEventListener('abort', aborted)
    world.invalidate?.()
  })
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
 * The images `world` draws while `pick` takes them, each made by `keep` in its frame's own task
 * (`followImages`), with the records of each (`recordsOf`), and where it was cut (`pick`'s cut, or
 * the stall): the world's readers open only until the records are in, never while what the capture
 * makes of them is still being made; run as `CaptureRun` says.
 */
export async function capture<T>(
  world: StatsSource,
  pick: Picker,
  keep: (metrics: FrameMetrics, canvas: HTMLCanvasElement) => T,
  { signal, progress, ended }: CaptureRun = {},
) {
  const readers = await openReaders(world).catch((error) => {
    ended?.()
    throw error
  })
  try {
    const tell = telling(progress)
    const { kept: taken, stalled } = await followImages(
      world,
      pick,
      (metrics, canvas) => {
        readers.want(metrics)
        const made = keep(metrics, canvas)
        tell.kept(metrics)
        return made
      },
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
