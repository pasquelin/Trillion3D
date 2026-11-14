// THE RENDER SCALE'S AIM (`scaleTick.ts` `observeFrame`): the whole refreshes the dynamic
// resolution fits each image to — the fewest whose interval holds what an image needs at the
// scale's floor with the room its own sway asks (`aimAfter`), never one that shows fewer than
// `LEAST_IMAGE_RATE` images a second: 216 Hz, from 216 a second down to 30.9, seven refreshes;
// 120 Hz, 120, 60, 40 or 30; 60 Hz, 60 or 30. The loop begins its frames that many refreshes
// apart (`../cadence.ts` `spans`), the pace slotting their images (`scaleTick.ts` `paces`), and
// the scale rises to the most that aim holds: the fastest rate the floor holds first, the image
// then takes the rest of its slot.
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { GRID_TOLERANCE } from '../refreshClock.ts'
import { SECOND_MS } from './scaleTargets.ts'

/** The fewest images a second the controller aims at while a scale within its bounds holds them:
 *  under it a view no longer reads as motion. */
const LEAST_IMAGE_RATE = 30
/** The newest images the aim reads at most (`dynamicResolution.ts` `weighCosts`): the history's
 *  sixteen by default, sorted at each GPU time. */
const AIM_SAMPLES = 32
/** The fewest needs a faster aim is judged on: fewer read no sway — a history begun again after
 *  its panic holds one. */
const LEAST_NEEDS = 5
/** The least sway a need is read with, ms: the browser rounds the GPU timer to 100 µs, under
 *  which a sway reads none. */
const LEAST_SWAY_MS = 0.1
/** A need this far past a whole number of refreshes still fits them, ms: a product's rounding. */
const ROUNDING_MS = 1e-9

/** The most refreshes of a reading's refresh, `r.period` ms, an aim spans: the slowest whole
 *  divisor of the refresh that still shows `LEAST_IMAGE_RATE` images a second, within the refresh
 *  clock's tolerance — 4 at 120 Hz, 2 at 60, 4 at 144 (36 a second), 5 at 165, 7 at 216 —, one at
 *  least. Read from its field: a frame passes no number. */
export const slowestOf = (r: { period: number }) =>
  Math.max(1, Math.floor(SECOND_MS / LEAST_IMAGE_RATE / r.period + GRID_TOLERANCE))

/** What the aim is judged on (`aimAfter`), written in place at each GPU time the controller fits
 *  (`scaleTick.ts` `aimFrom`), ms unless said: how the history's GPU time follows the scale, the
 *  power of the scale it goes as (`exponent`, learnt and kept by `dynamicResolution.ts`
 *  `weighCosts`: the area's 2 until the history spans scales); what the device runs each frame
 *  beside the image (`beside`), which no scale shortens; the interval the newest images need at the
 *  scale's floor, the middle of them (`needMs`, NaN unread), how far the high one passes it
 *  (`swayMs`), how many were read (`count`) and the scratch they are sorted in (`needs`, its length
 *  the most read), as `weighCosts` reads them — or the default fraction's guard its own
 *  (`scaleGuard.ts` `aimGuard`) —; the display's refresh; the aim in force, refreshes. No share of
 *  an interval is taken off: the sway is the margin. Fields: a GPU time boxes no number. */
export const createAimReading = () => ({
  exponent: 2,
  beside: 0,
  needMs: Number.NaN,
  swayMs: 0,
  count: 0,
  needs: new Float64Array(AIM_SAMPLES),
  period: Number.NaN,
  aim: 1,
})
export type AimReading = ReturnType<typeof createAimReading>

/** The sway a reading's need is judged with, ms: what it read, the timer's grain at the least
 *  (`LEAST_SWAY_MS`). */
export const aimSway = (r: Pick<AimReading, 'swayMs'>) => Math.max(r.swayMs, LEAST_SWAY_MS)

/**
 * The aim after the reading `r`, whole refreshes — a page's frame cap apart: the budget and the
 * spacing take the slower of the two (`../cadence.ts` `budgetRefreshes`), the pace raised to the
 * aim alone (`../framePace.ts` `paceAtLeast`), so an image under a cap waits no longer for its
 * slot. An aim holds where its interval holds the middle need with its sway over it (`needMs +
 * swayMs`, the sway the timer's grain at the least, `LEAST_SWAY_MS`) — what an image needs at the
 * floor, the work beside it and the script's time of its frame where longer counted in
 * (`weighCosts`):
 *
 * - slower, at once, where the aim in force does not hold: the fewest that hold, `slowestOf` at
 *   most, where the floor draws and the pace takes what the cost asks past it;
 * - faster where a fewer refreshes hold the need with a second sway free, read on `LEAST_NEEDS`
 *   images at the least: the fewest such. The margin either way is the sway the images read, no
 *   share of the interval: a need that sways about an interval turns the aim once, never to and
 *   fro, and a steady one takes the fastest whole interval it fits — at 216 Hz, 22 ms of GPU
 *   swaying by 0.4 holds five refreshes, 23.15 ms, 43 images a second; behind 4.5 ms of the
 *   device's own, six, 36 a second;
 * - else the one in force. A need not read keeps it.
 */
export function aimAfter(r: AimReading) {
  const most = slowestOf(r),
    ms = r.needMs,
    sway = aimSway(r)
  if (!(ms >= 0)) return clamp(r.aim, 1, most)
  const holds = Math.min(most, Math.max(1, Math.ceil((ms + sway - ROUNDING_MS) / r.period)))
  if (holds >= r.aim) return holds
  if (r.count < LEAST_NEEDS) return Math.min(r.aim, most)
  return Math.min(r.aim, most, Math.max(holds, Math.ceil((ms + 2 * sway - ROUNDING_MS) / r.period)))
}
