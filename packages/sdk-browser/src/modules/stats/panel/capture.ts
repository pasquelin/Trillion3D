import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { drawingSize } from '../../../gpu/core/drawingSize.ts'
import { followCanvasImages, NO_IMAGE } from '../../../gpu/core/canvasRecord.ts'
import { worldPartsOf } from '../../../session/world/session.ts'
import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsSource } from '../collect.ts'
import { unprofiledOnFrame } from '../profile.ts'
import { openReaders, recordsOf } from './captureRecords.ts'
import { clockAt, telling, type CaptureCut, type Picker, type Progress } from './captureCadence.ts'
import { keptNone, watchImages } from './captureWatch.ts'

/**
 * THE CAPTURE OF A WORLD'S IMAGES WITH THEIR RECORDS, which the snap (`snap.ts`), the series
 * (`series.ts`) and the record (`record.ts`) are made of: the images drawn, each chosen in its
 * frame and kept (a picture at a definition, a video's frame) in the task that puts it on the
 * canvas, each with its record — its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as
 * the world's own readers file them while the capture runs (`captureRecords.ts`) —, then one zip
 * of them (`captureZip.ts`).
 */

/** The definitions a capture is taken at: the height of its pictures, the view's aspect kept, or
 *  the canvas's own (`native`); 720 the default — the picture is there to see, not to read a pixel. */
export const DEFINITIONS = [360, 540, 720, 1080, 1440, 'native'] as const
export type Definition = (typeof DEFINITIONS)[number]
export const DEFAULT_DEFINITION: Definition = 720

/** A capture of the view over a time: its pictures' definition and how long it runs, ms (`null`
 *  until it is stopped). */
export interface CaptureOptions {
  readonly definition: Definition
  readonly forMs: number | null
}

/** How a capture runs: stopped early by `signal` (refused with its reason, an `AbortError`, when
 *  no image was kept yet), told by `progress` (`telling`), told before its first image of the
 *  wait for a load that withholds the view's images (`loading`, the wait, ms, each step), and
 *  `ended` called once its images ended — whatever ended them, a failure too —, while what it
 *  makes of them is still being made. */
export interface CaptureRun {
  readonly signal?: AbortSignal
  readonly progress?: Progress
  readonly loading?: (sinceMs: number) => void
  readonly ended?: () => void
}

/** How a snap is run: stopped early (`signal`), its wait for a load told (`loading`), and told once
 *  its image is taken (`ended`), while its PNG and its zip are still being made. */
export type SnapRun = Pick<CaptureRun, 'signal' | 'loading' | 'ended'>

/** How long a capture that ends waits for the frame after its last image and for the images it
 *  kept still due on the canvas (`followImages`), ms: `NEXT_IMAGE_INTERVALS` of the world's images
 *  as its last frame read them apart (`rafIntervalMs`) — a paced image goes there at its slot, no
 *  later than the next image's frame (`framePace.ts` `presentsAfter`) —, `NEXT_FRAME_WAIT_MS` at
 *  least, `NEXT_IMAGE_MOST_MS` at most: within the wait that ends it as a stall. */
const NEXT_FRAME_WAIT_MS = 250,
  NEXT_IMAGE_INTERVALS = 4,
  NEXT_IMAGE_MOST_MS = 2_000
const lastWait = (intervalMs: number | null | undefined) =>
  clamp(NEXT_IMAGE_INTERVALS * (intervalMs ?? 0), NEXT_FRAME_WAIT_MS, NEXT_IMAGE_MOST_MS)

/** The size of a picture of `canvas` at `definition`: that height, the aspect it is drawn at kept — a
 *  buffer kept while it moves has another (`drawingSize`) —, never past its own size. */
export function pictureOfCanvas(definition: Definition, canvas: HTMLCanvasElement) {
  const { width, height } = drawingSize(canvas)
  if (definition === 'native' || definition >= height) return { width, height }
  return { width: Math.max(1, Math.round((width * definition) / height)), height: definition }
}

/** An image a capture kept: its metrics (a copy: the world writes its own in place, its views'
 *  too), its time (`atMs`, `clockAt`), the canvas's size at it, what the capture made of it in the
 *  task that put it on the canvas (`made`: `null` until then, for good where it did not go there
 *  while the capture ran), and whether an image numbered after it went there first (`passed`): it
 *  never will. */
export interface KeptImage<T> {
  readonly metrics: FrameMetrics
  readonly atMs: number
  readonly canvas: { readonly width: number; readonly height: number }
  made: T | null
  passed: boolean
}

/** The image `metrics` describe kept, as `KeptImage` says: its metrics written as JSON in the
 *  frame's task — the least work there, and what its record writes —, read back once asked. */
function keptImage<T>(metrics: FrameMetrics, canvas: HTMLCanvasElement): KeptImage<T> {
  const text = JSON.stringify(metrics)
  let read: FrameMetrics | undefined
  return {
    get metrics() {
      return (read ??= JSON.parse(text) as FrameMetrics)
    },
    atMs: clockAt(metrics),
    canvas: pictureOfCanvas('native', canvas),
    made: null,
    passed: false,
  }
}

/** What a capture makes of an image it kept, in the task showing it, its rank among them. */
type Keep<T> = (metrics: FrameMetrics, canvas: HTMLCanvasElement, rank: number) => T

/** The images a capture of `world` keeps into `kept`, each made by `keep` in the task that puts it
 *  on its canvas (`failed` as it throws: nothing of it leaves into that task's submit), paired by
 *  its number with those its world's presenter tells (`followCanvasImages`, counted by the world's
 *  clock of images: `worldPartsOf`): one told before it is kept — put there with its frame — at
 *  once, every view of the frame drawn; else once told; one an image numbered after it passed,
 *  never (`passed`). An image told with no number, or by another world, leaves the canvas holding
 *  none of this capture's (`NO_IMAGE`): it pairs and passes none. One its world does not number is
 *  made at once: nothing tells it. A world whose clock is not known is refused, saying so
 *  (`CAPTURE_NO_CLOCK`): none of its images would pair. */
function canvasImages<T>(
  kept: KeptImage<T>[],
  keep: Keep<T>,
  world: StatsSource,
  failed: (error: unknown) => void,
) {
  const canvas = world.canvas!,
    numbering = worldPartsOf(world)?.diagnostic.time.clock,
    waiting: { image: number; rank: number }[] = []
  if (!numbering) throw new Error('CAPTURE_NO_CLOCK: no clock of images known for the world')
  let shown = NO_IMAGE
  const make = (rank: number) => {
    try {
      kept[rank].made = keep(kept[rank].metrics, canvas, rank)
    } catch (error) {
      failed(error)
    }
  }
  return {
    waits: () => waiting.length > 0,
    heard(image: number, by: object | undefined) {
      shown = by === numbering ? image : NO_IMAGE
      while (waiting.length && !(waiting[0].image > shown)) {
        const one = waiting.shift()!
        if (one.image === shown) make(one.rank)
        else kept[one.rank].passed = true
      }
    },
    kept(metrics: FrameMetrics) {
      const image = metrics.image ?? NO_IMAGE,
        rank = kept.push(keptImage<T>(metrics, canvas)) - 1
      if (image === shown || image === NO_IMAGE) make(rank)
      else waiting.push({ image, rank })
    },
  }
}

/**
 * The images `world` draws while `pick` takes them, each kept (`KeptImage`, told to `chosen`) in
 * its frame's task, made by `keep` in the one task the canvas holds it in (`canvasImages`); a held
 * frame presents none and is not offered, nor, before the first image kept, one withheld while the
 * view loads (`withheld`), which never goes on the canvas: the capture waits through the load,
 * telling it (`loading`, each step), `LOAD_WAIT_MS` from the first withheld at most
 * (`captureWatch.ts`) — past it refused by name (`CAPTURE_LOADING`); one withheld after is kept as
 * `pick` says of a withheld image — on a grid of its own, the cadence's left as it was —, its
 * record saying it never went there. Ends when
 * `pick` says so, at the frame after the last one kept (`'last'`, `signal` aborted: that frame
 * makes the last row whole) once none waits for the canvas — within `lastWait`, else without
 * them —, or with what was kept once no image came for `IMAGE_WAIT_MS` (`stalled`); refused
 * when none was kept (stopped: `signal`'s reason; else `CAPTURE_NO_IMAGE`), with no canvas or no
 * clock of its images known (`canvasImages`), or as `keep` throws or the world refuses its frame
 * hook. It follows the canvas and watches for a stall only once that hook is set: a hook refused
 * leaves nothing of it.
 */
function followImages<T>(
  world: StatsSource,
  pick: Picker,
  keep: Keep<T>,
  chosen: (metrics: FrameMetrics) => void,
  signal?: AbortSignal,
  loading?: (sinceMs: number) => void,
): Promise<{ kept: KeptImage<T>[]; stalled: boolean }> {
  const { canvas } = world
  if (!canvas) return Promise.reject(new Error('CAPTURE_NO_CANVAS: the world shows no canvas'))
  return new Promise((resolve, reject) => {
    const kept: KeptImage<T>[] = []
    let ending = false,
      framed = false,
      nextFrame: ReturnType<typeof setTimeout> | undefined
    const finish = (how: 'ended' | 'stalled' | 'loading' | { error: unknown }) => {
      ending = true
      stop()
      unfollow()
      watch.stop()
      clearTimeout(nextFrame)
      signal?.removeEventListener('abort', aborted)
      if (typeof how === 'object') reject(how.error)
      else if (kept.length) resolve({ kept, stalled: how === 'stalled' })
      else reject(keptNone(how, signal))
    }
    const shown = canvasImages(kept, keep, world, (error) => finish({ error }))
    const ended = () => void (framed && !shown.waits() && finish('ended'))
    const last = ({ rafIntervalMs }: FrameMetrics) => {
      if (ending) return
      ending = true
      nextFrame = setTimeout(() => finish('ended'), lastWait(rafIntervalMs))
      world.invalidate?.()
    }
    const aborted = () => (kept.length ? last(kept.at(-1)!.metrics) : finish('ended'))
    const stop = unprofiledOnFrame(world)(({ metrics }) => {
      if (ending) return void ((framed = true), ended())
      if (metrics.frameHeld || HELD_FRAME_VERDICTS.has(metrics.frameVerdict!)) return
      // Drawn, never on the canvas: before the first image, the load is waited through.
      if (metrics.frameVerdict === 'withheld' && !kept.length) return watch.withheld()
      watch.drawn()
      const asked = pick(metrics, kept.length)
      if (asked === 'stop') return void ((framed = true), shown.waits() ? last(metrics) : ended())
      if (asked === 'skip') return
      chosen(metrics)
      shown.kept(metrics)
      if (asked === 'last') last(metrics)
    })
    const unfollow = followCanvasImages(canvas, (image, by) => {
        shown.heard(image, by)
        if (ending) ended()
      }),
      watch = watchImages(finish, loading)
    if (signal?.aborted) return aborted()
    signal?.addEventListener('abort', aborted)
    world.invalidate?.()
  })
}

/** The time from the first image `taken` to the last, ms. */
const spanOf = (taken: readonly KeptImage<unknown>[]) => taken.at(-1)!.atMs - taken[0].atMs

/**
 * The images `world` draws while `pick` takes them, each made by `keep` in the task showing it
 * (`followImages`), with the records of each (`recordsOf`), and where it was cut (`pick`'s cut, or
 * the stall): the world's readers open only until the records are in, never while what the capture
 * makes of them is still being made; run as `CaptureRun` says.
 */
export async function capture<T>(
  world: StatsSource,
  pick: Picker,
  keep: Keep<T>,
  { signal, progress, loading, ended }: CaptureRun = {},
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
      keep,
      (metrics) => (readers.want(metrics), tell.kept(metrics)),
      signal,
      loading,
    ).finally(() => (tell.ended(), ended?.()))
    const stall = stalled && { kept: taken.length, sinceMs: spanOf(taken), by: 'stall' as const }
    const cut: CaptureCut | null = pick.cut ?? (stall || null)
    return { taken, cut, records: await recordsOf(readers, taken) }
  } finally {
    readers.close()
  }
}
export type Captured<T> = Awaited<ReturnType<typeof capture<T>>>
