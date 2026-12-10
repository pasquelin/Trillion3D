import type { StatsSource } from '../collect.ts'
import { capture, type CaptureRun, type Definition } from './capture.ts'
import {
  imageName,
  imageRecord,
  noPicture,
  pictured,
  pictureOf,
  shownOf,
  takenOn,
  zipOf,
} from './captureZip.ts'

/**
 * Snaps the next image `world` shows (`capture`) — waiting through a load that withholds its images
 * from the screen, `LOAD_WAIT_MS` at most —: its picture at `definition` and its record —
 * its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as the world's own readers file
 * them, open only while the snap is taken — beside the report shown (`report`), in one zip named by
 * the image and its time: `trillion3d-<image>-<mm-ss-mmm>.zip`, holding the PNG and the JSON.
 * Refused when the picture could not be made (`CAPTURE_NO_PICTURE`), the image not put on the
 * canvas while the snap ran included, said as its record says it (`shownOf`), and when the load
 * never ended (`CAPTURE_LOADING`). Through the load it tells its wait (`run.loading`), and
 * `run.signal` stops it, refused with its reason.
 */
export async function snap(
  world: StatsSource,
  definition: Definition,
  report: () => unknown,
  { signal, loading }: Pick<CaptureRun, 'signal' | 'loading'> = {},
) {
  const {
    taken: [one],
    records: [records],
  } = await capture(
    world,
    () => 'last',
    (_, canvas) => pictureOf(canvas, definition),
    { signal, loading },
  )
  const { made } = one,
    picture = made && pictured([one.metrics, 0], definition, made.size, await made.png)
  if (!picture) throw noPicture('the image', made ? made.error : shownOf(one))
  const name = imageName(one.metrics),
    shown = imageRecord(one, records, picture)
  const record = {
    schema: 'trillion3d-snap/1',
    ...shown,
    picture: { ...shown.picture!, definition },
    ...takenOn(report),
  }
  const zipped = await zipOf([
    [picture.file, picture.png],
    [`${name}.json`, record],
  ])
  return { name: `${name}.zip`, zip: zipped, record }
}
