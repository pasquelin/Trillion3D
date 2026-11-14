// THE DEFAULT FRACTION'S GUARD (`scaleTick.ts` `guardFrame`): the render scale a page leaves unset
// is the display's default fraction (`renderScaleOption.ts`), the image the same moving or still;
// where it no longer shows `LEAST_IMAGE_RATE` images a second, the controller lowers it by whole
// sixteenths of it, a step a second at the soonest, and gives them back four seconds at the soonest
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
import { AIM_BAND } from './scaleAim.ts'

/** The steps the guard takes the default fraction down by: a sixteenth of it per axis, an eighth
 *  of its pixels at its top. */
const RUNGS = 16
/** The newest GPU times the guard reads, and the fewest it judges on: their middle one is past a
 *  lone hitch, which a weighed mean carries for the whole ring. */
const GUARD_SAMPLES = 9,
  LEAST_SAMPLES = 5
/** How long the guard's reading must ask a lower rung, or a higher one, before it steps, ms: a
 *  rate under 30 a second is short-lived, a step back up waits for a cost that stayed down. */
const DOWN_MS = 1000,
  UP_MS = 4000

/**
 * The guard's state, fields of one object stored in place: whether the controller may govern the
 * default fraction (`governs`) and does (`on`: the default asked, below the display's own size,
 * where the targets are apart and an image is drawn in their corner); the fraction (`max`), its
 * floor and the rung of the floor (`last`); the rung in force and its scale; the way the reading
 * asks (1 down, −1 up, 0 none) and since when, ms; the time and the image's target the reading is
 * judged at (`now`, `target`), written by the frame; whether the session withholds its image while
 * its view loads (`withheld`), whose frames it does not read; what it read (`newestCosts`).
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
  reading: { exponent: 2, at: 1, count: 0, costs: new Float64Array(GUARD_SAMPLES) },
})
type ScaleGuard = ReturnType<typeof createScaleGuard>

/** The guard at `rung`, its scale with it: a sixteenth of the fraction a rung, the floor at the
 *  last. Fields only: a frame boxes no number. */
function stepGuard(g: ScaleGuard, rung: number) {
  g.rung = rung
  g.scale = Math.max(g.floor, g.max * (1 - rung / RUNGS))
  g.asks = 0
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
 * The rung after the guard's reading — the middle of its newest times, brought to its scale
 * (`reading`), against the image's target (`target`), at `now`: where the middle time passes the
 * target, the fewest rungs below that hold it, the last at most; where it holds it, the most rungs
 * above whose time holds it with `AIM_BAND` of it free; the guard steps once its reading asked that
 * way for `DOWN_MS`, or `UP_MS` up, the rungs it asks then. Between the two a cost that sways
 * moves nothing. Fewer than `LEAST_SAMPLES` times judge nothing. Fields only: a frame boxes no
 * number.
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
        g.target * (1 - AIM_BAND)
    )
      rung--
  const asks = Math.sign(rung - g.rung)
  if (asks !== g.asks) {
    g.asks = asks
    g.since = g.now
    return
  }
  if (asks === 0 || g.now - g.since < (asks > 0 ? DOWN_MS : UP_MS)) return
  stepGuard(g, rung)
  g.since = g.now
}
