import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeImage } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { WhyImage } from '../../../diagnostic/why/types.ts'
import { pictureOfCanvas, type Captured, type Definition, type KeptImage } from './capture.ts'
import { clockOf, clockText } from './dom.ts'
import { zip } from './zip.ts'

/**
 * WHAT A CAPTURE SAVES (`capture.ts`): each image's picture and its record, named by the image and
 * its time, in one zip — a snap's, or a series' and a record's beside their `index.json`.
 */

/** The picture of `canvas` at `definition`: its `size` as the canvas stands, and its PNG (`png`),
 *  read now (the task showing it), handed to an encoder whole (no copy) — `null` when it could
 *  not be made (the canvas lost meanwhile: why in `error`), what the capture holds of it left
 *  whole. The image presented, not `capture.surface`'s: that one draws the view again offscreen,
 *  a new image. */
export function pictureOf(canvas: HTMLCanvasElement, definition: Definition) {
  const size = pictureOfCanvas(definition, canvas)
  const options = { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' }
  const picture = { size, png: Promise.resolve<Blob | null>(null), error: null as unknown }
  picture.png = createImageBitmap(canvas, options as ImageBitmapOptions)
    .then((bitmap) => {
      const page = new OffscreenCanvas(size.width, size.height)
      page.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
      return page.convertToBlob({ type: 'image/png' })
    })
    .catch((error: unknown) => ((picture.error = error), null))
  return picture
}

/** The refusal of a capture whose picture `of` (the image's, or the series') could not be made,
 *  with the browser's own reason (`error`), or what its record says of the canvas (`shownOf`). */
export const noPicture = (of: string, error: unknown) =>
  new Error(`CAPTURE_NO_PICTURE: no picture of ${of} could be made (${error})`, { cause: error })

/** What the record of an image a capture kept says of the canvas: on it, its picture taken there;
 *  never on it — replaced before its slot: an image numbered after it went there first
 *  (`KeptImage.passed`) —; or not on it while the capture ran — still due as the capture ended,
 *  its view closed —, neither of the last two with a picture (`KeptImage.made`). */
const ON_CANVAS = 'on the canvas',
  NEVER_SHOWN = 'never on the canvas',
  NOT_SHOWN = 'not on the canvas while the capture ran'

/** What the record of `kept` says of the canvas (`ON_CANVAS`, `NEVER_SHOWN`, `NOT_SHOWN`). */
export const shownOf = ({ made, passed }: KeptImage<unknown>) =>
  made !== null ? ON_CANVAS : passed ? NEVER_SHOWN : NOT_SHOWN

/** The name an image's files take: `trillion3d-<kind>-<image>-<mm-ss-mmm>` (no kind for a snap);
 *  an image the world does not number (no `ImageClock`) by its rank in the capture (`rank`). */
export function imageName({ image, imageAtMs }: FrameMetrics, kind?: string, rank = 0) {
  const clock = imageAtMs == null ? '' : `-${clockOf(imageAtMs).replaceAll(/[:.]/g, '-')}`
  return `trillion3d${kind ? `-${kind}` : ''}-${image ?? `image${rank}`}${clock}`
}

/** A picture made, as a capture saves it: its file, its size, its PNG. */
export interface Pictured {
  readonly file: string
  readonly width: number
  readonly height: number
  readonly png: Blob
}

/** The picture of the image `metrics` describe once made (`png`; `null`: not made), the `rank`th
 *  of its capture: its PNG named by the image (`imageName`) and the height it has (a canvas lower
 *  than the definition asked keeps its own), or `native`. */
export const pictured = (
  [metrics, rank]: readonly [FrameMetrics, number],
  definition: Definition,
  size: { width: number; height: number },
  png: Blob | null,
): Pictured | null =>
  png && {
    file: `${imageName(metrics, undefined, rank)}-${definition === 'native' ? 'native' : `${size.height}p`}.png`,
    ...size,
    png,
  }

/** The stamp of the image `metrics` describe, as the panel's clock and a video's frame show it:
 *  `#image · mm:ss.mmm`. */
export const stampOf = (metrics: FrameMetrics) =>
  clockText(metrics.image ?? null, metrics.imageAtMs ?? null)

/** An image's record: its stamp (its number, time and clock), the canvas's size at it, whether it
 *  went on the canvas (`shown`: `shownOf`), its metrics, its time and why, and its picture (`null`:
 *  none saved). */
export const imageRecord = (
  kept: KeptImage<unknown>,
  records: { time: TimeImage | null; why: WhyImage[] },
  picture: Pictured | null = null,
) => ({
  image: kept.metrics.image ?? null,
  atMs: kept.metrics.imageAtMs ?? null,
  clock: stampOf(kept.metrics),
  canvas: kept.canvas,
  shown: shownOf(kept),
  metrics: kept.metrics,
  ...records,
  picture: picture && { file: picture.file, width: picture.width, height: picture.height },
})

/** What every capture's record says beside its images: where it was taken, and the report the
 *  panel showed (`report`). */
export const takenOn = (report: () => unknown) => ({
  url: globalThis.location?.href ?? null,
  report: report(),
})

/** The zip of a capture's `files`, each its name and its content: a picture or a video (a blob),
 *  else a record, written as JSON. */
export const zipOf = (files: readonly (readonly [string, unknown])[]) =>
  zip(
    files.map(([name, content]) => ({
      name,
      bytes: content instanceof Blob ? content : new Blob([JSON.stringify(content, null, 2)]),
    })),
  )

/**
 * A series' or a record's zip (`kind`), named by its first image
 * (`trillion3d-<kind>-<image>-<mm-ss-mmm>.zip`): its `files`, the `pictures` made (each image's,
 * `null` where none), then `index.json` — its schema, its `options`, where it was cut, what its
 * kind adds (`extra`), every image's record in time order with its picture, where it was taken.
 */
export async function captureZip<T, O, X extends object>(
  kind: 'series' | 'record',
  { taken, records, cut }: Captured<T>,
  about: { options: O; report: () => unknown; extra: X },
  pictures: readonly (Pictured | null)[],
  files: readonly (readonly [string, Blob])[] = [],
) {
  const index = {
    schema: `trillion3d-${kind}/1`,
    options: about.options,
    cut,
    ...about.extra,
    count: taken.length,
    images: taken.map((one, k) => imageRecord(one, records[k], pictures[k] ?? null)),
    ...takenOn(about.report),
  }
  const shown = pictures.flatMap((one) => (one ? [[one.file, one.png] as const] : []))
  return {
    name: `${imageName(taken[0].metrics, kind)}.zip`,
    zip: await zipOf([...files, ...shown, ['index.json', index]]),
    index,
  }
}
