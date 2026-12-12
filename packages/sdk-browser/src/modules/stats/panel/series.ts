import type { StatsSource } from '../collect.ts'
import { capture, type CaptureOptions, type CaptureRun } from './capture.ts'
import { cadence } from './captureCadence.ts'
import { captureZip, noPicture, pictured, pictureOf, shownOf } from './captureZip.ts'
import { record } from './record.ts'

/** A series: a capture (`CaptureOptions`) of a picture every `everyMs` (`0`: every image, as a
 *  video — a record, `record.ts`; refused below 0, or not a number: `CAPTURE_EVERY`). */
export interface SeriesOptions extends CaptureOptions {
  readonly everyMs: number
}

/** The pictures a series takes at most; the PNGs still being made at most, past which a picture
 *  is skipped. */
export const SERIES_MOST = 240
const PICTURES_MAKING = 4

/**
 * A series of snaps of `world` (`SeriesOptions`): a picture at its cadence until it ends, each with
 * its record (`capture.ts`), its size the canvas's as it stands at that image, run as `run` says
 * (`CaptureRun`); cut short (`cut`) at `SERIES_MOST` pictures or by a stall; refused when no
 * picture could be made (`CAPTURE_NO_PICTURE`). Every image (`everyMs` 0) is recorded as a video
 * instead (`record`). Then one zip (`captureZip`): the PNGs, each named by its image and time, and
 * `index.json` — the series' options, where it was cut, and the records in time order, each with
 * the canvas's size and its PNG (`null`: not made, or the image not on the canvas, said in its
 * `shown`) — beside the report shown (`report`).
 */
export async function series(
  world: StatsSource,
  options: SeriesOptions,
  report: () => unknown,
  run: CaptureRun = {},
) {
  if (!(options.everyMs >= 0))
    throw new Error(
      `CAPTURE_EVERY: a series takes a picture every 0 ms or more, not ${options.everyMs}`,
    )
  if (options.everyMs === 0) return record(world, options, report, run)
  let making = 0
  const pick = cadence({ ...options, most: SERIES_MOST, busy: () => making >= PICTURES_MAKING })
  const captured = await capture(
    world,
    pick,
    (_, shown) => {
      const picture = pictureOf(shown, options.definition)
      making++
      void picture.png.then(() => making--)
      return picture
    },
    run,
  )
  const pngs = await Promise.all(captured.taken.map(({ made }) => made?.png ?? null))
  const pictures = captured.taken.map(({ metrics, made }, k) =>
    made ? pictured([metrics, k], options.definition, made.size, pngs[k]) : null,
  )
  const [first] = captured.taken
  if (!pictures.some(Boolean))
    throw noPicture('the series', first.made ? first.made.error : shownOf(first))
  return captureZip('series', captured, { options, report, extra: {} }, pictures)
}
