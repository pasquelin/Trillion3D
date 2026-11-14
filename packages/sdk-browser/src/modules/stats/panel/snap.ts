import type { StatsSource } from '../collect.ts'
import { capture, NOT_SHOWN, type Definition } from './capture.ts'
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
 * Snaps the next image `world` draws (`capture`): its picture at `definition`, taken as it goes on
 * the canvas — with its frame, or at its slot a tick or more on —, and its record —
 * its stamp (`#image · mm:ss.mmm`), its metrics, its time and why as the world's own readers file
 * them, open only while the snap is taken — beside the report shown (`report`), in one zip named by
 * the image and its time: `trillion3d-<image>-<mm-ss-mmm>.zip`, holding the PNG and the JSON. An
 * image that never goes on the canvas — one drawn after it went first — is not the one snapped:
 * the next is taken, the first of them that went there snapped (`KeptImage.shown`). Refused when
 * the picture could not be made, or no image went on the canvas (`CAPTURE_NO_PICTURE`).
 */
export async function snap(world: StatsSource, definition: Definition, report: () => unknown) {
  const { taken, records } = await capture(
    world,
    () => 'last',
    (_, canvas) => pictureOf(canvas, definition),
  )
  const at = Math.max(
      0,
      taken.findIndex((kept) => kept.shown),
    ),
    one = taken[at]
  const { made } = one
  const picture = made && pictured([one.metrics, 0], definition, made.size, await made.png)
  if (!picture) throw noPicture('the image', made ? made.error : NOT_SHOWN)
  const name = imageName(one.metrics),
    shown = imageRecord(one, records[at], picture)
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
