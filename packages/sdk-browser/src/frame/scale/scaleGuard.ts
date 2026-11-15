// THE DEFAULT FRACTION'S GUARD (`scaleTick.ts` `guardFrame`): the render scale a page leaves unset
// is the display's default fraction (`renderScaleOption.ts`), the image the same moving or still,
// which the guard moves by sixty-fourths of it, the rate first. Its aim is the fewest whole
// refreshes the image at the rate's floor holds (`rate`: half the display per axis, the reference's
// own least, or the fraction where it is under it), 30 a second at the slowest; its rung the largest
// image that holds that aim with a sway of its times — under the fraction, or above it up to the
// display's own size where the fraction leaves its slot spare —, so that no slot is left idle. A
// rung under the rate's floor is taken only to hold 30 a second, never for a faster rate, the floor
// of `'auto'` its least (`autoFloor`). A step down is taken as soon as the middle of the newest
// times passes the aim's target, in whole sixteenths; a step up four seconds at the soonest after
// the cost left room for it, a second sway free (`aimGuard`, `judgeGuard`), above the fraction once
// its render targets are made (`ceiling`, `held`). A step is seldom and whole, never a drift: the
// histories kept at the drawn size — the screen probes', the translucent reflections' — start over
// at each one, the indirect light gathering again from its first image, while the temporal
// antialiasing's, kept at the display's size, reprojects through it. It acts on the session's main
// view alone, and never where the world's clock is its own (`governs`: a fixed time step, a
// reference — the bench's deterministic mode), nor on a scale the page names.
import {
  asksDefault,
  autoFloor,
  ENGINE_LEAST,
  type RenderScale,
  type RenderScaleBounds,
} from './renderScaleOption.ts'
import { aimAfter, aimSway, slowestOf, type AimReading } from './scaleAim.ts'
import { allocationOf } from './scaleTargets.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'

/** The rungs the guard moves the default fraction by: a sixty-fourth of it per axis, about 3 % of
 *  its pixels at its top; a step down lands on every `DOWN`-th, whole sixteenths, as many as the
 *  newest times ask at once, so that a cost that rises restarts the histories no more often than
 *  sixteenths did, and a cost that leaves room takes the sixty-fourths back. */
const RUNGS = 64,
  DOWN = 4
/** The largest scale the guard steps up to: the display's own size. */
const TOP = 1
/** The most of a middle time its sway is read as (`aimGuard`): a rung's step of a cost that goes as
 *  the area, an eighth. A sway past it is a hitch no rung follows — 100 ms one image in eight among
 *  15 — and moves nothing, as it moves no middle. */
const SWAY_CAP = 1 / 8
/** The newest GPU times the guard reads, and the fewest it judges on: their middle one is past a
 *  lone hitch, which a weighed mean carries for the whole ring — four heavy images of nine move
 *  nothing, a fifth does. */
const GUARD_SAMPLES = 9,
  LEAST_SAMPLES = 5
/** How long the guard's reading must ask a higher rung before it steps back up, ms: a cost that
 *  stayed down. A lower rung is taken at once: the reading's middle is past a hitch already, and a
 *  second's wait was a second of images over the interval — at the boss's strafe, 20 a second. */
const UP_MS = 4000

/**
 * The guard's state, fields of one object stored in place: whether the controller may govern the
 * default fraction (`governs`) and does (`on`: the default asked, below the display's own size,
 * where the targets are apart and an image is drawn in their corner); the fraction (`max`), its
 * floor, the rate's floor (`rate`) and the least scale the aim in force lets a rung reach
 * (`bottom`: the rate's floor, the floor for the slowest aim), and the rung of the display's own
 * size (`first`); the rung in force — under the fraction where positive, above it where negative —,
 * its scale, and the rung the last step down left (`left`, NaN none); the scale the render targets
 * are asked at (`ceiling`) and the one those in place hold (`held`); whether the reading asks a
 * higher rung (−1, 0 none: a lower one is taken at once) and since when, ms; the time the reading
 * is judged at (`now`), the most its middle time may be ere a step down (`target`) and the most a
 * higher rung's may be for a step up (`room`), and the guard's aim, whole refreshes (`aim`, unread
 * infinite), written by the frame (`aimGuard`) beside the script's lead the pace reads high
 * (`lead`, ms); whether the session withholds its image while its view loads (`withheld`), whose
 * frames it does not read; what it read (`newestCosts`).
 */
export const createScaleGuard = (governs: boolean) => ({
  governs,
  on: false,
  max: 1,
  floor: 1,
  rate: 1,
  bottom: 1,
  first: 0,
  rung: 0,
  scale: 1,
  left: Number.NaN,
  ceiling: 1,
  held: 1,
  asks: 0,
  since: Number.NaN,
  now: Number.NaN,
  target: Number.NaN,
  room: Number.NaN,
  aim: Number.POSITIVE_INFINITY,
  lead: 0,
  withheld: false,
  reading: {
    ...{ exponent: 2, at: 1, fresh: 0, count: 0, swayMs: 0 },
    costs: new Float64Array(GUARD_SAMPLES),
  },
})
type ScaleGuard = ReturnType<typeof createScaleGuard>

/** A GPU time the guard recorded (`scaleTick.ts` `guardFrame`): one more of its window, the times
 *  since its last step, `GUARD_SAMPLES` at most. */
export function guardTimed(g: ScaleGuard) {
  if (g.reading.fresh < GUARD_SAMPLES) g.reading.fresh++
}

/** The scale of `rung`: a sixty-fourth of the fraction a rung, under it where positive, above it
 *  where negative, between the bottom (`bottom`) and the display's own size. */
const scaleAt = (g: ScaleGuard, rung: number) =>
  Math.min(TOP, Math.max(g.bottom, g.max * (1 - rung / RUNGS)))

/** The highest rung whose scale is `scale` at the most: the display's own size, the first. Never
 *  −0, which no small integer holds. */
const rungUnder = (g: ScaleGuard, scale: number) =>
  scale >= TOP ? g.first : Math.ceil((1 - scale / g.max) * RUNGS - 1e-9) + 0

/** The middle time `ms`, read at the guard's scale, brought to `rung` by the power its times go as
 *  (`newestCosts`). */
const costAt = (g: ScaleGuard, ms: number, rung: number) =>
  ms * Math.pow(scaleAt(g, rung) / g.scale, g.reading.exponent)

/**
 * The guard at `rung`, its scale with it; its window begun again (`reading.fresh`): the times of the
 * scale it left judge no step more, and the next waits for `LEAST_SAMPLES` since — where a step down
 * at once on the middle of nine that still held the scale left stepped again three images on, the
 * boss's frame from three sixteenths to the floor. Fields only: a frame boxes no number.
 */
function stepGuard(g: ScaleGuard, rung: number) {
  g.rung = rung
  g.scale = scaleAt(g, rung)
  g.asks = 0
  g.reading.fresh = 0
}

/** The guard back at the default fraction, its reading's ask dropped: other bounds, or a timer
 *  fallen silent, which leaves it no cost to step on. */
export function resetGuard(g: ScaleGuard) {
  g.bottom = g.floor
  stepGuard(g, 0)
  g.left = g.since = Number.NaN
  g.aim = Number.POSITIVE_INFINITY
}

/** The guard of the `bounds` a page's `option` gives: on where it asks the display's default
 *  fraction and that fraction is below the display's own size, at that fraction, its targets asked
 *  at it. */
export function armGuard(
  g: ScaleGuard,
  option: RenderScale | undefined,
  bounds: RenderScaleBounds,
) {
  g.on = g.governs && !bounds.auto && asksDefault(option) && bounds.max < 1
  g.max = bounds.max
  g.floor = autoFloor(bounds.max)
  g.rate = Math.min(g.max, Math.max(g.floor, ENGINE_LEAST))
  g.first = g.on ? Math.floor((1 - TOP / g.max) * RUNGS + 1e-9) : 0
  g.ceiling = g.held = g.max
  resetGuard(g)
}

/** The scale the render targets in place hold, `made` (`ScaleControl.drew`), the ceiling at the
 *  most — larger ones are made again at it: a guard above the fraction and above them — made
 *  smaller since, a memory cap (`scaleMemory.ts`) — steps down to them at once, the fraction at the
 *  lowest, as no image is drawn past them (`renderedSize`). */
export function holdGuard(g: ScaleGuard, made: number) {
  g.held = Math.min(made, g.ceiling)
  if (g.rung < 0 && g.scale > g.held + 1e-9) stepGuard(g, Math.min(0, rungUnder(g, g.held)))
}

/** The most the middle time may be for the guard's aim to hold, before the share: the aim's
 *  interval less the work beside the image and a sway (`aimSway`), the GPU's bound; and the pace's
 *  serial one, the whole aim begun a refresh before its image is shown (`../framePaceLaw.ts`
 *  `leastIn`, its delay the aim and one): the script's lead read high, the image's high time — its
 *  middle and a sway — and the margin within the aim's refreshes and one, a sway more for the spread
 *  the law weighs a whole spacing on (`wholeHolds`: under a sway where the GPU's bound leaves one).
 *  The stricter. A lead past the aim's own interval, which the law refuses on the script alone
 *  (`fits`), is no image's to hold. */
function slotOf(g: ScaleGuard, r: AimReading, sway: number) {
  const gpu = g.aim * r.period - r.beside,
    serial = (g.aim + 1) * r.period - g.lead - FRAME_MARGIN_MS - sway
  return Math.min(gpu, serial) - sway
}

/**
 * The guard's aim and the bounds its reading is judged against (`judgeGuard`), after that reading
 * and the reading `r` of the refresh (`period`) and of what the device runs beside each image
 * (`beside`), ms, its times taken where a frame may take `share` of an interval ere it is over —
 * none before `LEAST_SAMPLES` times since the last step, the aim and the bounds kept:
 *
 * - the aim, the rate first: the fewest whole refreshes the image at the rate's floor holds — its
 *   middle time brought there by the power its times go as, as `weighCosts` brings one to the
 *   bounds' floor —, with the work beside it and its sway, and the pace's serial bound with the
 *   script's lead (`slotOf`); faster with a second sway free, slower at once, the slowest, 30 a
 *   second, at most (`aimAfter`). An aim faster than the slowest keeps the rungs at the rate's floor
 *   at the least (`bottom`): no image under it for rate. 27 ms at the 0.54 of a 2840×2020 buffer
 *   beside 0.6 is 23.1 at half the display: three refreshes of 120 Hz, 40 a second;
 * - the target, the most the middle time may be for the image to hold that aim (`slotOf`): past it,
 *   a step down; the room, a sway under it: a higher rung's time under it steps up. The slot's spare
 *   goes to the image, under the fraction or past it, and the second sway keeps a rung taken at the
 *   target's edge from coming down for its middle's own noise — its high one is the steadier.
 *
 * The sway is the newest times' (`newestCosts`), `SWAY_CAP` of the middle time at most. Fields
 * only: a frame boxes no number.
 */
export function aimGuard(g: ScaleGuard, r: AimReading, share: number) {
  const { reading } = g,
    n = reading.count
  if (n < LEAST_SAMPLES) return
  const middle = reading.costs[n >> 1]
  r.swayMs = Math.min(reading.swayMs, SWAY_CAP * middle) / share
  r.count = n
  const sway = aimSway(r),
    atRate = (middle * Math.pow(g.rate / g.scale, reading.exponent)) / share
  r.needMs = atRate + Math.max(r.beside, g.lead + FRAME_MARGIN_MS + sway - r.period)
  r.aim = g.aim
  g.aim = aimAfter(r)
  g.bottom = g.aim < slowestOf(r) ? g.rate : g.floor
  g.target = slotOf(g, r, sway) * share
  g.room = g.target - sway * share
}

/** The fewest sixteenths under the guard's rung whose cost, the middle time `ms` brought to them,
 *  the target holds, the bottom's rung at the most (`bottom`). */
function downFrom(g: ScaleGuard, ms: number) {
  const lowest = rungUnder(g, g.bottom)
  let rung = g.rung
  while (rung < lowest) {
    rung = Math.min(lowest, (Math.floor(rung / DOWN) + 1) * DOWN)
    if (!(costAt(g, ms, rung) > g.target)) break
  }
  return rung
}

/** The most sixty-fourths above the guard's rung whose cost, `ms` brought to them, the room holds,
 *  the display's own size at the most: at and above the rung a step down left (`left`), a sway less —
 *  a rung its own cost took the guard off is asked again on a cost that left it, never on the same
 *  one's noise. */
function upFrom(g: ScaleGuard, ms: number) {
  const past = 2 * g.room - g.target
  let rung = g.rung
  while (rung > g.first && costAt(g, ms, rung - 1) <= (rung - 1 <= g.left ? past : g.room)) rung--
  return rung
}

/** `rung` above the guard's as far as the render targets in place hold it (`held`), the targets
 *  asked at the eighth of the display that holds `rung` (`ceiling`, `allocationOf`): the rest of the
 *  step waits for them, the reading's ask kept. */
function heldUp(g: ScaleGuard, rung: number) {
  const asked = scaleAt(g, rung)
  if (!(asked > g.held + 1e-9)) return rung
  g.ceiling = Math.max(g.ceiling, allocationOf(asked))
  return Math.max(rung, Math.min(g.rung, rungUnder(g, g.held)))
}

/**
 * The rung after the guard's reading — the middle of its newest times since its last step, brought
 * to its scale (`reading`), against its bounds (`aimGuard`), at `now`: where the middle time passes
 * the target, the fewest sixteenths below that hold it (`downFrom`), taken at once; where it holds
 * it, the most sixty-fourths above whose time the room holds (`upFrom`), taken once its reading
 * asked them for `UP_MS`, as far as the render targets in place hold them (`heldUp`). Between the
 * two a cost that sways moves nothing. Fewer than `LEAST_SAMPLES` times since the last step judge
 * nothing. Fields only: a frame boxes no number.
 */
export function judgeGuard(g: ScaleGuard) {
  const { reading: r } = g
  if (r.count < LEAST_SAMPLES) return
  const ms = r.costs[r.count >> 1],
    rung = ms > g.target ? downFrom(g, ms) : upFrom(g, ms),
    asks = Math.sign(rung - g.rung)
  if (asks <= 0 && asks !== g.asks) {
    g.asks = asks
    g.since = g.now
    return
  }
  if (asks === 0 || (asks < 0 && g.now - g.since < UP_MS)) return
  const to = asks < 0 ? heldUp(g, rung) : rung
  if (to === g.rung) return
  if (to > g.rung) g.left = g.rung
  else if (to <= g.left) g.left = Number.NaN
  stepGuard(g, to)
  g.since = g.now
}
