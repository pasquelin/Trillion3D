// THE RENDER SCALE'S AIM (`scaleTick.ts` `observeFrame`): the whole refreshes the dynamic
// resolution fits each image to. The display's refresh while a scale within the bounds holds it;
// past the floor's reach, the best whole divisor of the refresh the floor still holds, never one
// that shows fewer than `LEAST_IMAGE_RATE` images a second — 120 Hz: 120, 60, 40 or 30 a second;
// 60 Hz: 60 or 30. The loop begins its frames that many refreshes apart (`../cadence.ts` `spans`),
// the pace slotting their images (`scaleTick.ts` `paces`), and the scale rises to the most that aim
// holds: the image takes back what a rate it cannot reach would have cost it.
import { GRID_TOLERANCE } from '../refreshClock.ts'
import { SECOND_MS } from './scaleTargets.ts'

/** The fewest images a second the controller aims at while a scale within its bounds holds them:
 *  under it a view no longer reads as motion. */
export const LEAST_IMAGE_RATE = 30
/** The share of a faster aim's target the cost must leave free for the aim to take it: a cost that
 *  sways about a target turns the aim once, never to and fro (on a 120 Hz display, 7.6 ms at the
 *  floor passes one refresh's 7.5-ms target and aims at two; it comes back to one under 6.75 ms
 *  only). */
export const AIM_BAND = 0.1

/** The most refreshes of `period` ms an aim spans: the slowest whole divisor of the refresh that
 *  still shows `LEAST_IMAGE_RATE` images a second, within the refresh clock's tolerance — 4 at
 *  120 Hz, 2 at 60, 4 at 144 (36 a second), 5 at 165 —, one at least. */
export const slowestAim = (period: number) =>
  Math.max(1, Math.floor(SECOND_MS / LEAST_IMAGE_RATE / period + GRID_TOLERANCE))

/** `slowestAim` of a reading's refresh, read from its field: a frame passes no number. */
export const slowestOf = (r: { period: number }) =>
  Math.max(1, Math.floor(SECOND_MS / LEAST_IMAGE_RATE / r.period + GRID_TOLERANCE))

/** What the aim is judged on (`aimAfter`), written in place at each GPU time the controller fits
 *  (`scaleTick.ts` `aimFrom`), ms unless said: how the history's GPU time follows the scale, the
 *  power of the scale it goes as (`exponent`, learnt and kept by `dynamicResolution.ts`
 *  `weighCosts`: the area's 2 until the history spans scales), and its time at the scale's floor,
 *  each image's brought there by that power, NaN unread; the display's refresh; the share of an
 *  aim's interval the fit targets (`fit`: its headrooms); what the device runs each frame beside the
 *  image (`beside`), which no scale shortens; the aim in force, refreshes. Fields: a GPU time boxes
 *  no number. */
export const createAimReading = () => ({
  exponent: 2,
  floorMs: Number.NaN,
  period: Number.NaN,
  fit: 1,
  beside: 0,
  aim: 1,
})
export type AimReading = ReturnType<typeof createAimReading>

/**
 * The aim after the reading `r`, whole refreshes — a page's frame cap apart: the budget and the
 * spacing take the slower of the two (`../cadence.ts` `budgetRefreshes`), the pace raised to the
 * aim alone (`../framePace.ts` `paceAtLeast`), so an image under a cap waits no longer for its slot:
 *
 * - slower, at once, where the floor's cost passes the target of the aim in force: the fewest
 *   refreshes whose target holds it — the controller has no lower scale to draw at —, `slowestAim`
 *   at most, where the floor draws and the pace takes what the cost asks past it;
 * - faster where the floor's cost holds a fewer refreshes' target with `AIM_BAND` of it free: the
 *   fewest such. The floor's cost is read by the power the history shows (`exponent`): read by the
 *   area alone from a scale above the floor, an image whose shadows, fields and geometry fall with
 *   none of it reads the floor short, and an aim taken on it would find the floor over its target
 *   and turn back — once, the turn itself spanning the scales the power is then learnt on;
 * - else the one in force. A cost not read keeps it.
 */
export function aimAfter(r: AimReading) {
  // An aim of `n` refreshes targets `n · step − less`: its interval less what the device runs
  // beside the image, the fit's share of it. Written out: a frame calls nothing that returns a number.
  const most = slowestOf(r),
    step = r.period * r.fit,
    less = r.beside * r.fit,
    ms = r.floorMs
  if (!(ms >= 0)) return Math.min(Math.max(r.aim, 1), most)
  let holds = 1
  while (holds < most && ms > holds * step - less) holds++
  if (holds >= r.aim) return holds
  for (let n = holds; n < r.aim; n++) if (ms <= (n * step - less) * (1 - AIM_BAND)) return n
  return Math.min(r.aim, most)
}
