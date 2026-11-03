import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeHandle, TimeImage } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { WhyHandle, WhyImage } from '../../../diagnostic/why/types.ts'
import type { StatsSource } from '../collect.ts'
import { unprofiledOnFrame } from '../profile.ts'
import { clockOf } from './dom.ts'
import { clockText } from './render.ts'
import { zip } from './zip.ts'

/** The definitions a snap is taken at: the height of its picture, the view's aspect kept, or the
 *  canvas's own (`native`); 720 the default — the picture is there to see, not to read a pixel. */
export const DEFINITIONS = [360, 540, 720, 1080, 1440, 'native'] as const
export type Definition = (typeof DEFINITIONS)[number]
export const DEFAULT_DEFINITION: Definition = 720

/** How long a snap waits for a drawn image, then for its records, ms. */
const IMAGE_WAIT_MS = 5_000,
  RECORDS_WAIT_MS = 1_500

/** @internal The size of a picture at `definition` of a canvas `width` × `height`: that height,
 *  the canvas's aspect kept, never past the canvas's own size. */
export function pictureSize(definition: Definition, width: number, height: number) {
  if (definition === 'native' || definition >= height) return { width, height }
  return { width: Math.max(1, Math.round((width * definition) / height)), height: definition }
}

/** The world's readers a snap keeps while it is taken: the frame's time, every image timed and a
 *  still view drawn (`drawStill`: the image snapped is drawn, read in the frame that presents it),
 *  and why each image was; none the world lacks. Each opened is closed by `close`, whichever
 *  failed to open. */
function openReaders(world: StatsSource) {
  const readers: { time?: TimeHandle; why?: WhyHandle } = {}
  const opening = (async () => {
    readers.time = await world.diagnostic?.time.open({ every: 1, drawStill: true })
    readers.why = await world.diagnostic?.why?.open()
  })()
  return { readers, opening, close: () => (readers.time?.close(), readers.why?.close()) }
}

/** What a snap took of its image: its metrics (a copy: the engine writes them in place), its
 *  picture at its definition, and the canvas's size. */
interface Taken {
  metrics: FrameMetrics
  picture: Promise<Blob>
  size: { width: number; height: number }
  canvas: { width: number; height: number }
}

/** The PNG of `bitmap`, `size` wide and high. */
async function pngOf(bitmap: ImageBitmap, size: { width: number; height: number }) {
  const picture = new OffscreenCanvas(size.width, size.height)
  picture.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return picture.convertToBlob({ type: 'image/png' })
}

/** The next image `world` draws and presents, read from its canvas in the frame's own task — the
 *  image of that exact frame, the one its metrics describe — at `definition`; a held frame waits
 *  for the next. Refused after `IMAGE_WAIT_MS` with none (a world that draws no more). */
function takeNextImage(world: StatsSource, definition: Definition): Promise<Taken> {
  const { canvas } = world
  if (!canvas) return Promise.reject(new Error('SNAP_NO_CANVAS: the world shows no canvas'))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop()
      reject(new Error(`SNAP_NO_IMAGE: no image drawn in ${IMAGE_WAIT_MS / 1000} s`))
    }, IMAGE_WAIT_MS)
    const stop = unprofiledOnFrame(world)(({ metrics }) => {
      // A frame held — still, on an answer or on targets — presents no image of its own.
      if (metrics.frameHeld || HELD_FRAME_VERDICTS.has(metrics.frameVerdict!)) return
      stop()
      clearTimeout(timer)
      const size = pictureSize(definition, canvas.width, canvas.height)
      const options = { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' }
      const picture = createImageBitmap(canvas, options as ImageBitmapOptions).then((bitmap) =>
        pngOf(bitmap, size),
      )
      const shown = { width: canvas.width, height: canvas.height }
      resolve({ metrics: { ...metrics }, picture, size, canvas: shown })
    })
    world.invalidate?.()
  })
}

/** Whether `row` is the record of the image `metrics` describe: its number in the world and in
 *  its session, its verdict — a frame held on an answer shares the next image's number. */
const isOf = (row: { image: number; frame: number; verdict: string }, metrics: FrameMetrics) =>
  row.image === metrics.image && row.frame === metrics.frame && row.verdict === metrics.frameVerdict

/** The records of the image `metrics` describe, read from the snap's own readers once its GPU
 *  samples landed (`flush`): its time, and its why — every view drawn in its frame shares its
 *  number; a frame held on an answer before it does too, and is left out —, or what they hold
 *  after `RECORDS_WAIT_MS`; at once, with no reader of the time. */
async function recordsOf(readers: { time?: TimeHandle; why?: WhyHandle }, metrics: FrameMetrics) {
  const times: TimeImage[] = [],
    whys: WhyImage[] = []
  const until = performance.now() + RECORDS_WAIT_MS
  for (;;) {
    await readers.time?.flush()
    times.push(...(readers.time?.read()?.images ?? []))
    whys.push(...(readers.why?.read()?.images ?? []))
    const time = times.find((row) => isOf(row, metrics)) ?? null
    if (time || !readers.time || performance.now() >= until) {
      const why = whys.filter(
        (row) => row.image === metrics.image && !HELD_FRAME_VERDICTS.has(row.verdict),
      )
      return { time, why }
    }
    await new Promise((done) => setTimeout(done, 100))
  }
}

/** A clock as a file name reads it: `-01-01-234`. */
const fileClock = (atMs: number | null) =>
  atMs === null ? '' : `-${clockOf(atMs).replaceAll(/[:.]/g, '-')}`

/**
 * Snaps the next image `world` draws: its picture at `definition` (`takeNextImage`) and its
 * record — its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as the world's own
 * readers file them (`openReaders`, open only while the snap is taken), the report shown beside
 * (`report`) — in one zip, named by the image and its time: `trillion3d-<image>-<mm-ss-mmm>.zip`,
 * holding the PNG and the JSON of the same name.
 */
export async function snap(world: StatsSource, definition: Definition, report: () => unknown) {
  const { readers, opening, close } = openReaders(world)
  try {
    await opening
    const taken = await takeNextImage(world, definition)
    const { metrics } = taken
    const image = metrics.image ?? null,
      atMs = metrics.imageAtMs ?? null
    const records = await recordsOf(readers, metrics)
    const name = `trillion3d-${image ?? 'image'}${fileClock(atMs)}`
    // Named by the height it has: a canvas lower than the definition asked keeps its own.
    const file = `${name}-${definition === 'native' ? 'native' : `${taken.size.height}p`}.png`
    const record = {
      schema: 'trillion3d-snap/1',
      ...{ image, atMs, clock: clockText(image, atMs), url: globalThis.location?.href ?? null },
      picture: { file, definition, ...taken.size },
      canvas: taken.canvas,
      metrics,
      ...records,
      report: report(),
    }
    const png = new Uint8Array(await (await taken.picture).arrayBuffer())
    const json = new TextEncoder().encode(JSON.stringify(record, null, 2))
    const files = [
      { name: file, bytes: png },
      { name: `${name}.json`, bytes: json },
    ]
    return { name: `${name}.zip`, zip: zip(files), record }
  } finally {
    close()
  }
}
