import {
  HELD_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeImage } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { WhyImage } from '../../../diagnostic/why/types.ts'
import type { StatsSource } from '../collect.ts'

/**
 * THE RECORDS OF A CAPTURE'S IMAGES (`capture.ts`): the world's own readers open while it runs —
 * the frame's time and why each image was —, their rows filed by image, those of the images kept
 * alone.
 */

/** How often the readers are read while a capture runs: each keeps its last 512 images. */
const READ_EVERY_MS = 250

/** The records of a capture's images, by their number in the world (`ImageClock`): the rows of
 *  the frame's time and of why its readers read while it ran, of the images it kept (`wanted`)
 *  alone. */
interface RecordBook {
  wanted: Set<number>
  time: Map<number, TimeImage[]>
  why: Map<number, WhyImage[]>
}

/** Files each of `rows` of an image `wanted` in `book` under its image. */
function file<T extends { image: number }>(
  book: Map<number, T[]>,
  wanted: ReadonlySet<number>,
  rows: readonly T[] = [],
) {
  for (const row of rows) {
    if (!wanted.has(row.image)) continue
    const kept = book.get(row.image)
    if (kept) kept.push(row)
    else book.set(row.image, [row])
  }
}

/** The world's readers a capture keeps while it runs: the frame's time, every image timed and a
 *  still view drawn (`drawStill`: each image kept is drawn, read as it goes on the canvas),
 *  and why each image was; none the world lacks; the capture refused as the world refuses either
 *  (the one opened closed). Read every `READ_EVERY_MS` into one book, so no row of an image kept
 *  passes out of a reader's last 512 before it is filed: an image is kept (`want`) in the task
 *  of the frame that drew it, before any read of its rows. */
export async function openReaders(world: StatsSource) {
  const book: RecordBook = { wanted: new Set(), time: new Map(), why: new Map() }
  const time = await world.diagnostic?.time.open({ every: 1, drawStill: true })
  let why
  try {
    why = await world.diagnostic?.why?.open()
  } catch (error) {
    time?.close()
    throw error
  }
  const read = () => {
    file(book.time, book.wanted, time?.read()?.images)
    file(book.why, book.wanted, why?.read()?.images)
  }
  const reading = setInterval(read, READ_EVERY_MS)
  return {
    book,
    /** The image `metrics` describe is kept: its rows are filed. */
    want: (metrics: FrameMetrics) => void book.wanted.add(metrics.image!),
    /** The image `image` names is let go: its rows are filed no more, those filed dropped. */
    forget: (image: number) => {
      book.wanted.delete(image)
      book.time.delete(image)
      book.why.delete(image)
    },
    /** Reads every row landed, each GPU sample in flight waited for (`TimeHandle.flush`). */
    flushed: async () => (await time?.flush(), read()),
    close() {
      clearInterval(reading)
      time?.close()
      why?.close()
    },
  }
}

/** Whether `row` is the record of the image `metrics` describe: its number in the world and in
 *  its session, its verdict — a frame held on an answer shares the next image's number. */
const isOf = (row: { image: number; frame: number; verdict: string }, metrics: FrameMetrics) =>
  row.image === metrics.image && row.frame === metrics.frame && row.verdict === metrics.frameVerdict

/** The records of the images `kept` describe, read once every GPU sample in flight landed — a
 *  frame drawn after the last one kept, its row is whole (`TimeHandle.read`) —: each one's time
 *  (`null` when its row never landed: the images stalled, no frame after the last), and its why —
 *  every view drawn in its frame shares its number; a frame held on an answer before it does too,
 *  and is left out. */
export async function recordsOf(
  readers: Awaited<ReturnType<typeof openReaders>>,
  kept: readonly { readonly metrics: FrameMetrics }[],
) {
  await readers.flushed()
  const { book } = readers
  return kept.map(({ metrics }) => ({
    time: book.time.get(metrics.image!)?.find((row) => isOf(row, metrics)) ?? null,
    why: (book.why.get(metrics.image!) ?? []).filter(
      (row) => !HELD_FRAME_VERDICTS.has(row.verdict),
    ),
  }))
}
