import type { StatsSource } from '../collect.ts'
import { capture, type Definition } from './capture.ts'
import {
  imageName,
  imageRecord,
  noPicture,
  pictured,
  pictureOf,
  takenOn,
  zipOf,
} from './captureZip.ts'

/**
 * Snaps the next image `world` draws (`capture`): its picture at `definition` and its record —
 * its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as the world's own readers file
 * them, open only while the snap is taken — beside the report shown (`report`), in one zip named by
 * the image and its time: `trillion3d-<image>-<mm-ss-mmm>.zip`, holding the PNG and the JSON.
 * Refused when the picture could not be made (`CAPTURE_NO_PICTURE`).
 */
export async function snap(world: StatsSource, definition: Definition, report: () => unknown) {
  const {
    taken: [one],
    records: [records],
  } = await capture(
    world,
    () => 'last',
    (_, canvas) => pictureOf(canvas, definition),
  )
  const picture = pictured([one.metrics, 0], definition, one.made.size, await one.made.png)
  if (!picture) throw noPicture('the image', one.made.error)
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
