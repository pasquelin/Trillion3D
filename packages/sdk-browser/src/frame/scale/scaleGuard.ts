// THE DEFAULT FRACTION'S GUARD (`scaleTick.ts` `guardFrame`): the render scale a page leaves unset
// is the display's default fraction (`renderScaleOption.ts`), the image the same moving or still;
// where it no longer shows `LEAST_IMAGE_RATE` images a second, the controller lowers it by whole
// sixteenths of it, as soon as the middle of its newest times passes the target — before an image
// is lost, the target a tenth under the interval; the times since its last step alone, five at
// least —, and gives them back four seconds at the soonest
// after the cost left room for them, the floor of `'auto'` its least (`autoFloor`). A step is
// seldom and whole, never a drift: the histories kept at the drawn size — the screen probes' —
// start over at each one, the indirect light gathering again from its first image, while the
// temporal antialiasing's, kept at the display's size, reprojects through it. It acts on the
// session's main view alone, and never where the world's clock is its own (`governs`: a fixed time
// step, a reference — the bench's deterministic mode), nor on a scale the page names.
import {
  asksDefault,
  autoFloor,
  type RenderScale,
  type RenderScaleBounds,
} from './renderScaleOption.ts'

/** The steps the guard takes the default fraction down by: a sixteenth of it per axis, an eighth
 *  of its pixels at its top. */
const RUNGS = 16
/** The share of the target a higher rung's time must leave free for the guard to take it: a cost
 *  that sways about a rung's target steps once, never to and fro. */
const UP_BAND = 0.1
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
 * floor and the rung of the floor (`last`); the rung in force and its scale; whether the reading
 * asks a higher rung (−1, 0 none: a lower one is taken at once) and since when, ms; the time and
 * the image's target the reading is judged at (`now`, `target`), written by the frame; whether the
 * session withholds its image while its view loads (`withheld`), whose frames it does not read;
 * what it read (`newestCosts`).
 */
export const createScaleGuard = (governs: boolean) => ({
  governs,
  on: false,
  max: 1,
  floor: 1,
  last: 0,
  rung: 0,
  scale: 1,
  asks: 0,
  since: Number.NaN,
  now: Number.NaN,
  target: Number.NaN,
  withheld: false,
  reading: { exponent: 2, at: 1, fresh: 0, count: 0, costs: new Float64Array(GUARD_SAMPLES) },
})
type ScaleGuard = ReturnType<typeof createScaleGuard>

/** A GPU time the guard recorded (`scaleTick.ts` `guardFrame`): one more of its window, the times
 *  since its last step, `GUARD_SAMPLES` at most. */
export function guardTimed(g: ScaleGuard) {
  if (g.reading.fresh < GUARD_SAMPLES) g.reading.fresh++
}

/**
 * The guard at `rung`, its scale with it: a sixteenth of the fraction a rung, the floor at the
 * last; its window begun again (`reading.fresh`): the times of the scale it left judge no step
 * more, and the next waits for `LEAST_SAMPLES` since — where a step down at once on the middle of
 * nine that still held the scale left stepped again three images on, the boss's frame from three
 * sixteenths to the floor. Fields only: a frame boxes no number.
 */
function stepGuard(g: ScaleGuard, rung: number) {
  g.rung = rung
  g.scale = Math.max(g.floor, g.max * (1 - rung / RUNGS))
  g.asks = 0
  g.reading.fresh = 0
}

/** The guard back at the default fraction, its reading's ask dropped: other bounds, or a timer
 *  fallen silent, which leaves it no cost to step on. */
export function resetGuard(g: ScaleGuard) {
  stepGuard(g, 0)
  g.since = Number.NaN
}

/** The guard of the `bounds` a page's `option` gives: on where it asks the display's default
 *  fraction and that fraction is below the display's own size, at that fraction. */
export function armGuard(
  g: ScaleGuard,
  option: RenderScale | undefined,
  bounds: RenderScaleBounds,
) {
  g.on = g.governs && !bounds.auto && asksDefault(option) && bounds.max < 1
  g.max = bounds.max
  g.floor = autoFloor(bounds.max)
  g.last = g.on ? Math.ceil((1 - g.floor / g.max) * RUNGS - 1e-9) : 0
  resetGuard(g)
}

/**
 * The rung after the guard's reading — the middle of its newest times since its last step, brought
 * to its scale (`reading`), against the image's target (`target`), at `now`: where the middle time
 * passes the target, the fewest rungs below that hold it, the last at most, taken at once; where it
 * holds it, the most rungs above whose time holds it with `UP_BAND` of it free, taken once its
 * reading asked them for `UP_MS`. Between the two a cost that sways moves nothing. Fewer than
 * `LEAST_SAMPLES` times since the last step judge nothing. Fields only: a frame boxes no number.
 */
export function judgeGuard(g: ScaleGuard) {
  const { reading: r, max, floor } = g
  if (r.count < LEAST_SAMPLES) return
  const ms = r.costs[r.count >> 1],
    k = r.exponent
  let rung = g.rung
  if (ms > g.target)
    while (
      rung < g.last &&
      ms * Math.pow(Math.max(floor, max * (1 - rung / RUNGS)) / g.scale, k) > g.target
    )
      rung++
  else
    while (
      rung > 0 &&
      ms * Math.pow(Math.max(floor, max * (1 - (rung - 1) / RUNGS)) / g.scale, k) <=
        g.target * (1 - UP_BAND)
    )
      rung--
  const asks = Math.sign(rung - g.rung)
  if (asks <= 0 && asks !== g.asks) {
    g.asks = asks
    g.since = g.now
    return
  }
  if (asks === 0 || (asks < 0 && g.now - g.since < UP_MS)) return
  stepGuard(g, rung)
  g.since = g.now
}
