// The default fraction's guard's aim and bounds (`scaleGuard.ts` `aimGuard`, `judgeGuard`): the rate
// first — the fewest whole refreshes the image at half the display holds, beside the work the device
// runs and the script's lead, 30 a second at the slowest —, then the largest image that holds it in
// sixty-fourths of the fraction, past the fraction where the render targets hold it. Where its aim
// was the slowest whatever the times, and its rungs sixteenths under the fraction alone, the boss's
// street drew 27 ms in four refreshes of 120 Hz, 30 a second, the device idle 6 ms of each.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aimGuard, armGuard, createScaleGuard, holdGuard, judgeGuard } from './scaleGuard.ts'
import { createAimReading } from './scaleAim.ts'
import { HZ120, HZ216 } from './scaleFit.fixture.ts'
import { createDynamicResolution, newestCosts, recordFrame } from './dynamicResolution.ts'
import { renderScaleBounds } from './renderScaleOption.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The default fraction of the boss's 2840×2020 drawing buffer, 0.540; and 0.5, a 3840×2160
 *  buffer's, half the display: its own rate's floor. */
const STREET = renderScaleBounds(undefined, 2840 * 2020).max,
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

/** A guard armed at the seat's fraction and set at its rung — its scale a sixty-fourth of the
 *  fraction a rung — that read the GPU times `times` drawn there: its aim and bounds read
 *  (`aimGuard`). */
function guardOf(times: readonly number[], seat: Seat) {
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
  Object.assign(g, { rung, scale, lead, aim })
  h.ignore = 0
  for (const ms of times) recordFrame(h, f, ms, scale)
  Object.assign(g.reading, { at: scale, fresh: times.length })
  newestCosts(h, f, g.reading)
  aimGuard(g, Object.assign(createAimReading(), { period, beside }), 1)
  return g
}

/** `count` GPU times of `ms` swaying by `amplitude` ms frame to frame. */
const swayed = (ms: number, amplitude: number, count = 9) =>
  Array.from({ length: count }, (_, k) => ms + amplitude * Math.sin(k))

/** Nine GPU times of `ms`. */
const steady = (ms: number) => swayed(ms, 0)

/** The boss's street at 120 Hz: 0.6 ms of the device's own beside each image, the script leading
 *  it by 4.7. */
const STREET_SEAT = { max: STREET, period: HZ120, beside: 0.6, lead: 4.7 }

test("the boss's street at 120 Hz: 27 ms at the default fraction is 23.1 at half the display, three refreshes; one sixteenth down at once, 40 a second", () => {
  // 23.7 ms with the work beside and its sway hold three refreshes, 25 ms. Their target: 25 less
  // 0.6 and the timer's grain of sway, 24.3 — the serial bound, 33.3 less the lead, the margin
  // and two sways, holds more.
  const g = guardOf(steady(27), { ...STREET_SEAT, rung: 0, aim: 4 })
  assert.equal(g.aim, 3)
  assert.ok(Math.abs(g.target - (3 * HZ120 - 0.6 - 0.1)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  // One sixteenth down draws 23.73 ms, under the target: taken at once.
  assert.equal(g.rung, 4)
  assert.equal(g.scale, STREET * (1 - 4 / 64))
  assert.equal(g.left, 0, 'the rung a step down left')
  // There, a sixty-fourth back draws 24.53, past the room: 1.27 ms of the slot left, the work
  // beside the image among it.
  const there = guardOf(steady(27 * (60 / 64) ** 2), { ...STREET_SEAT, rung: 4, aim: 3 })
  assert.equal(there.aim, 3)
  there.now = 0
  judgeGuard(there)
  assert.equal(there.rung, 4)
})

test('a script that leads the image by 10 ms: the aim holds where the image, its sway and the margin fit its refreshes and one behind the lead', () => {
  // 30.8 ms at half the display beside 1.5: four refreshes on the GPU alone, 33.3 ms. The pace
  // shows each image a refresh after the next frame begins, its work behind the script: 41.7 ms
  // less 10, the margin and two sways, 30.47 — past it, a sixteenth down.
  const seat = { max: HALF, rung: 0, period: HZ120 }
  const g = guardOf(steady(30.8), { ...seat, beside: 1.5, lead: 10, aim: 4 })
  assert.equal(g.aim, 4)
  assert.ok(Math.abs(g.target - (5 * HZ120 - 10 - 1 - 0.2)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 4)
  // 22 ms beside 0.6 holds three refreshes on the GPU; behind a lead of 10.5 the serial bound
  // needs four: slower at once.
  const led = guardOf(steady(22), { ...seat, beside: 0.6, lead: 10.5, aim: 3 })
  assert.equal(led.aim, 4)
})

test('a light view: 5 ms at the default fraction leaves its one refresh spare; the rungs past it, the targets asked an eighth of the display above them, taken once they are made', () => {
  // 4.3 ms at half the display beside 0.6: one refresh of 120 Hz. Its room, 7.53 ms, holds
  // fourteen sixty-fourths past the fraction (7.43 ms), the targets made at it.
  const g = guardOf(steady(5), { ...STREET_SEAT, rung: 0, lead: 1, aim: 1 })
  assert.equal(g.aim, 1)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 0, 'asked, not yet taken')
  g.now = 4000
  judgeGuard(g)
  assert.equal(g.rung, 0, 'the targets do not hold it yet')
  assert.equal(g.ceiling, 0.75, 'asked at 0.75 of the display')
  holdGuard(g, 0.75)
  g.now = 4001
  judgeGuard(g)
  assert.equal(g.rung, -14)
  assert.equal(g.scale, STREET * (1 + 14 / 64))
  // Targets made smaller since — a memory cap — take it down to them at once, never under the
  // fraction.
  holdGuard(g, 0.625)
  assert.equal(g.rung, -10)
  assert.ok(g.scale <= 0.625)
  holdGuard(g, HALF)
  assert.equal(g.rung, 0)
})

test("the boss's frame on a 216 Hz display: seven refreshes under the rate's floor, then six sixty-fourths up in one step into the slot's spare", () => {
  // 22 ms swaying by 0.4 eight sixty-fourths under half the display, beside 4.5 ms of the device's
  // own: 33.3 ms at half the display, seven refreshes' 32.4 at the most — 30 a second. Seven
  // refreshes less the 4.5 and two sways: room for 27.29 ms; six sixty-fourths up draw 27.04.
  const g = guardOf(swayed(22, 0.4), { max: HALF, rung: 8, period: HZ216, beside: 4.5 })
  assert.equal(g.aim, 7)
  const sway = g.target - g.room
  assert.ok(sway > 0.1 && sway < 0.4, `the sway ${sway}`)
  assert.ok(Math.abs(g.room - (7 * HZ216 - 4.5 - 2 * sway)) < 1e-9, `the room ${g.room}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 8, 'asked, not yet taken')
  g.now = 4000
  judgeGuard(g)
  assert.equal(g.rung, 2, 'six sixty-fourths up')
})

test('a rung a step down left is asked again with a sway more of room: its own cost’s noise never takes it back', () => {
  // 24 ms swaying by 1 eight sixty-fourths under half the display beside 1.15 at 120 Hz: four
  // refreshes, room for 30.65 ms. Seven sixty-fourths up draw 30.55 — past the room less a sway,
  // 29.88, where a step down left that rung; six, 29.59.
  const climbs = (left: number) => {
    const g = guardOf(swayed(24, 1), { max: HALF, rung: 8, period: HZ120, beside: 1.15 })
    g.left = left
    g.now = 0
    judgeGuard(g)
    g.now = 4000
    judgeGuard(g)
    return g
  }
  assert.equal(climbs(Number.NaN).rung, 1)
  assert.equal(climbs(1).rung, 2)
  // Taken up to it or past it, the rung left is forgotten.
  assert.ok(Number.isNaN(climbs(5).left))
})

test('a hitch one image in eight is no sway: the bounds keep their place', () => {
  // 100 ms twice among nine times of 15: their high one 85 ms past the middle, read as an eighth
  // of it, 1.875 ms — the target 24.3 ms, the middle under it, no step.
  const times = [15, 15, 15, 100, 15, 15, 15, 15, 100],
    g = guardOf(times, { max: HALF, rung: 0, period: HZ120, beside: 7.15 })
  assert.ok(Math.abs(g.target - (4 * HZ120 - 7.15 - 15 / 8)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 0)
})
