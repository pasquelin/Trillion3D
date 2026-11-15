// A default fraction's guard that read its times at a rung, for the guard's own tests
// (`scaleGuardAim.test.ts`, `scaleGuardClimb.test.ts`).
import { aimGuard, armGuard, createScaleGuard } from './scaleGuard.ts'
import { createAimReading } from './scaleAim.ts'
import { createDynamicResolution, newestCosts, recordFrame } from './dynamicResolution.ts'
import { renderScaleBounds } from './renderScaleOption.ts'
import { HZ120 } from './scaleFit.fixture.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The default fraction of the boss's 2840×2020 drawing buffer, 0.540; and 0.5, a 3840×2160
 *  buffer's, half the display: its own rate's floor. */
export const STREET = renderScaleBounds(undefined, 2840 * 2020).max,
  HALF = 0.5

/** What a guard reads: the default fraction, the rung its times were drawn at, the refresh, the
 *  device's own work beside each image and the script's lead, ms, and the aim in force. */
type Seat = {
  max: number
  rung: number
  period: number
  beside: number
  lead?: number
  aim?: number
}

/** What a guard held before it read: the power it learnt, its trial and its refusal. */
export type Held = Partial<ReturnType<typeof createScaleGuard>>

/** A guard armed at the seat's fraction, set at its rung — its scale a sixty-fourth of the
 *  fraction a rung — and holding `held`, that read the GPU times `times` drawn there: its aim and
 *  bounds read (`aimGuard`). */
export function guardOf(times: readonly number[], seat: Seat, held: Held = {}) {
  const { max, rung, period, beside, lead = 0, aim = Number.POSITIVE_INFINITY } = seat,
    g = createScaleGuard(true),
    scale = Math.min(1, max * (1 - rung / 64)),
    h = createDynamicResolution(),
    rules = resolveSettings(DYNAMIC_RESOLUTION_RULES, {}),
    f = {
      ...{ s: scale, bounds: { min: max, max }, edge: 1, edgeBudgetMs: 0, edgeMin: 0.3 },
      ...{ vsm: 1, vsmBudgetMs: 0, cpuMs: 0, rules },
    }
  armGuard(g, undefined, { auto: false, min: max, max })
  Object.assign(g, { rung, scale, lead, aim }, held)
  h.ignore = 0
  for (const ms of times) recordFrame(h, f, ms, scale)
  Object.assign(g.reading, { at: scale, fresh: times.length })
  newestCosts(h, f, g.reading)
  aimGuard(g, Object.assign(createAimReading(), { period, beside }), 1)
  return g
}

/** `count` GPU times of `ms` swaying by `amplitude` ms frame to frame. */
export const swayed = (ms: number, amplitude: number, count = 9) =>
  Array.from({ length: count }, (_, k) => ms + amplitude * Math.sin(k))

/** `count` GPU times of `ms`. */
export const steady = (ms: number, count = 9) => swayed(ms, 0, count)

/** The boss's street at 120 Hz: 0.6 ms of the device's own beside each image, the script leading
 *  it by 4.7. */
export const STREET_SEAT = { max: STREET, period: HZ120, beside: 0.6, lead: 4.7 }
