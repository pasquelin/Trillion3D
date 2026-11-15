// The contact sheet of one play of a ghost proof (#1598, `bench/kit/charts/sheet.ts`), built only
// for a case its run asks (`sheetFiles.ts`): the images it keeps — the last of the motion, the stop,
// the ones after it up to the pass's forgetting and four more, within the sheet's cap —, each the
// crop round the wake of the live image, its reference (the instant's where the proof drew one, the
// fresh world's from the stop on) and the mover's mask, nothing more; the sheet laid once the play
// ends and handed to the run's writer.
import type { ChartBox, ChartMotion, ChartPose } from '../../../bench/kit/charts/chart.ts'
import { cover, coverOf, type Screen } from '../../../bench/kit/charts/screen.ts'
import {
  composeSheet,
  cropOf,
  cropped,
  keptImages,
  sheetFit,
  type Sheet,
  type Tile,
} from '../../../bench/kit/charts/sheet.ts'

/** What a proof run hands its plays for the sheets asked: whether the case `name`'s is, and where
 *  it goes. */
export interface Sheets {
  asks(name: string): boolean
  write(name: string, sheet: Sheet): void
}

/** The sheet of a play of `motion` at `cadence`, `frames` images before its stop, whose pass
 *  forgets in `forget` images, `boxes` the chart's (`GhostDressed.boxes`): the mover's first. */
export function playSheet(
  screen: Screen,
  motion: ChartMotion,
  cadence: number,
  frames: number,
  forget: number,
  boxes: (pose: ChartPose) => readonly ChartBox[],
) {
  const { width, height } = screen
  const sweep = new Uint8Array(width * height),
    was = new Uint8Array(width * height)
  for (let j = 0; j <= frames; j++) {
    const pose = motion.at(j / cadence)
    const all = boxes(pose)
    cover(screen, pose, all, sweep)
    cover(screen, pose, all.slice(0, 1), was)
  }
  const crop = cropOf(sweep, width, height)
  const places = new Set(keptImages(frames, forget, sheetFit(crop, 3).most))
  const tiles: Tile[] = []
  return {
    /** Whether the image at `place` from the stop is kept. */
    wants: (place: number) => places.has(place),
    /** Keeps the image at `place`, drawn at `pose`, and its reference (none: not drawn). */
    keep(place: number, pose: ChartPose, live: Uint8Array, reference: Uint8Array | null) {
      const now = coverOf(screen, pose, boxes(pose).slice(0, 1))
      tiles.push({
        place,
        marked: place === forget,
        live: cropped(live, width, crop, 4),
        reference: reference && cropped(reference, width, crop, 4),
        now: cropped(now, width, crop, 1),
      })
    },
    sheet: () => composeSheet(crop, tiles, 3, cropped(was, width, crop, 1)),
  }
}
