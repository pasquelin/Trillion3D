// The default fraction's guard's aim and bounds (`scaleGuard.ts` `aimGuard`, `judgeGuard`): the rate
// first — the fewest whole refreshes the image at half the display holds, beside the work the device
// runs and the script's lead, 30 a second at the slowest —, then the largest image that holds it in
// sixty-fourths of the fraction, past the fraction where the render targets hold it. A time is
// brought to another scale by the power the guard's steps taught it, else never to a kinder cost:
// read as the area, the boss's street — 27 ms at 0.540 of the display, its side's cost — took a step
// for 40 a second that drew 25.3 ms and held 30, the slot left idle.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aimGuard,
  armGuard,
  createScaleGuard,
  guardTimed,
  holdGuard,
  judgeGuard,
} from './scaleGuard.ts'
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

/** What a guard held before it read: the power it learnt, its trial and its refusal. */
type Held = Partial<ReturnType<typeof createScaleGuard>>

/** A guard armed at the seat's fraction, set at its rung — its scale a sixty-fourth of the
 *  fraction a rung — and holding `held`, that read the GPU times `times` drawn there: its aim and
 *  bounds read (`aimGuard`). */
function guardOf(times: readonly number[], seat: Seat, held: Held = {}) {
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
const swayed = (ms: number, amplitude: number, count = 9) =>
  Array.from({ length: count }, (_, k) => ms + amplitude * Math.sin(k))

/** `count` GPU times of `ms`. */
const steady = (ms: number, count = 9) => swayed(ms, 0, count)

/** The boss's street at 120 Hz: 0.6 ms of the device's own beside each image, the script leading
 *  it by 4.7. */
const STREET_SEAT = { max: STREET, period: HZ120, beside: 0.6, lead: 4.7 }

test("the boss's street at 120 Hz, its power unknown: 27 ms at the default fraction is 25.0 at half the display read as its side — four refreshes, no step for rate, its slot's spare asked past the fraction", () => {
  // 25.6 ms with the work beside and its sway: past three refreshes. The room, four refreshes
  // less 0.6 and two sways of the timer's grain, 32.53, holds six sixty-fourths past the fraction
  // read as the area (32.30 ms): asked, the targets at 0.625 of the display.
  const g = guardOf(steady(27), { ...STREET_SEAT, rung: 0, aim: 4 })
  assert.equal(g.aim, 4)
  assert.ok(Math.abs(g.target - (4 * HZ120 - 0.6 - 0.1)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  g.now = 4000
  judgeGuard(g)
  assert.equal(g.rung, 0, 'not under the fraction')
  assert.equal(g.ceiling, 0.625, 'six sixty-fourths past it asked of the targets')
})

test('the street learnt to go as the area: the same times turn the aim to 40 a second, one sixteenth down at once, on trial', () => {
  // 23.1 ms at half the display: three refreshes' target, 25 ms less 0.6 and the grain of sway,
  // 24.3 — the serial bound, 33.3 less the lead, the margin and two sways, holds more. One
  // sixteenth down draws 23.73 ms.
  const g = guardOf(steady(27), { ...STREET_SEAT, rung: 0, aim: 4 }, { learnt: 2 })
  assert.equal(g.aim, 3)
  assert.ok(Math.abs(g.target - (3 * HZ120 - 0.6 - 0.1)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 4)
  assert.equal(g.scale, STREET * (1 - 4 / 64))
  assert.equal(g.left, 0, 'the rung a step down left')
  assert.equal(g.trial, 3, 'the faster aim on trial')
  assert.deepEqual([g.before, g.from], [27, STREET], 'the settled time it learns from')
  // There, a sixty-fourth back draws 24.53, past the room: 1.27 ms of the slot left, the work
  // beside the image among it.
  const seat = { ...STREET_SEAT, rung: 4, aim: 3 },
    there = guardOf(steady(27 * (60 / 64) ** 2), seat, { learnt: 2 })
  assert.equal(there.aim, 3)
  there.now = 0
  judgeGuard(there)
  assert.equal(there.rung, 4)
})

test('the power is learnt from the two settled middles around a step past a sixteenth, nine times after it, within half the side and the area', () => {
  // 27 ms at the default fraction, 25.31 one sixteenth down: the side, 1.
  const seat = { ...STREET_SEAT, rung: 4, aim: 4 },
    at = STREET * (1 - 4 / 64),
    side = guardOf(steady(27 * (60 / 64)), seat, { before: 27, from: STREET })
  assert.ok(Math.abs(side.learnt - 1) < 1e-9, `the power ${side.learnt}`)
  assert.ok(Number.isNaN(side.before), 'the pair read once')
  // Five times after it: not yet.
  const early = guardOf(steady(27 * (60 / 64), 5), seat, { before: 27, from: STREET })
  assert.ok(Number.isNaN(early.learnt) && early.before === 27)
  // A sixty-fourth's step is within a frame's noise: nothing learnt.
  const near = guardOf(steady(25), seat, { before: 25.4, from: at * (61 / 60) })
  assert.ok(Number.isNaN(near.learnt) && Number.isNaN(near.before))
  // A cube's fall is read as the area at the most.
  const steep = guardOf(steady(27 * (60 / 64) ** 3), seat, { before: 27, from: STREET })
  assert.equal(steep.learnt, 2)
})

test('a script that leads the image by 10 ms: the aim holds where the image, its sway and the margin fit its refreshes and one behind the lead', () => {
  // 30.8 ms at half the display beside 1.5: four refreshes on the GPU alone, 33.3 ms. The pace
  // shows each image a refresh after the next frame begins, its work behind the script: 41.7 ms
  // less 10, the margin and two sways, 30.47 — past it, a sixteenth down, the slowest aim's: no
  // trial.
  const seat = { max: HALF, rung: 0, period: HZ120 }
  const g = guardOf(steady(30.8), { ...seat, beside: 1.5, lead: 10, aim: 4 })
  assert.equal(g.aim, 4)
  assert.ok(Math.abs(g.target - (5 * HZ120 - 10 - 1 - 0.2)) < 1e-9, `the target ${g.target}`)
  g.now = 0
  judgeGuard(g)
  assert.equal(g.rung, 4)
  assert.ok(Number.isNaN(g.trial) && Number.isNaN(g.before), 'a cost that rose: no trial')
  // 22 ms beside 0.6 holds three refreshes on the GPU; behind a lead of 10.5 the serial bound
  // needs four: slower at once.
  const led = guardOf(steady(22), { ...seat, beside: 0.6, lead: 10.5, aim: 3 })
  assert.equal(led.aim, 4)
})

test('a faster aim its new rung does not hold is refused at once, and kept off while the cost is not a sway under the one that refused it', () => {
  // Four sixty-fourths past half the display, on trial for three refreshes: 24.5 ms beside 0.6
  // passes their 25 — read at half the display as the side, 23.06, it would take three again.
  const seat = { max: HALF, rung: -4, period: HZ120, beside: 0.6, aim: 3 }
  const g = guardOf(steady(24.5), seat, { trial: 3 })
  assert.equal(g.aim, 4)
  assert.equal(g.refused, 3)
  assert.ok(Math.abs(g.refusedAt - 24.5 * (0.5 / 0.53125)) < 1e-9, `refused at ${g.refusedAt}`)
  assert.ok(Number.isNaN(g.trial))
  // Held, by nine times: the trial ends.
  const held = guardOf(steady(23), seat, { trial: 3 })
  assert.equal(held.aim, 3)
  assert.ok(Number.isNaN(held.trial) && Number.isNaN(held.refused))
  // At half the display, refused at 24: 23.95 is no sway under it — four —; 23.85 is.
  const refused = { refused: 3, refusedAt: 24 },
    rate = { max: HALF, rung: 0, period: HZ120, beside: 0.6, aim: 4 }
  assert.equal(guardOf(steady(23.95), rate, refused).aim, 4)
  const fell = guardOf(steady(23.85), rate, refused)
  assert.equal(fell.aim, 3)
  assert.ok(Number.isNaN(fell.refused))
})

test('a light view: 5 ms at the default fraction leaves its one refresh spare; the rungs past it, the targets asked an eighth of the display above them, taken once they are made', () => {
  // 4.6 ms at half the display beside 0.6: one refresh of 120 Hz. Its room, 7.53 ms, holds
  // fourteen sixty-fourths past the fraction read as the area (7.43 ms), the targets made at it.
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
  assert.deepEqual([g.before, g.from], [5, STREET], 'a step up learns')
  // Targets made smaller since — a memory cap — take it down to them at once, never under the
  // fraction.
  holdGuard(g, 0.625)
  assert.equal(g.rung, -10)
  assert.ok(g.scale <= 0.625)
  assert.ok(Number.isNaN(g.before), 'a step the targets took learns nothing')
  holdGuard(g, HALF)
  assert.equal(g.rung, 0)
})

test("the boss's frame on a 216 Hz display: seven refreshes under the rate's floor, then six sixty-fourths up in one step into the slot's spare", () => {
  // 22 ms swaying by 0.4 eight sixty-fourths under half the display, beside 4.5 ms of the device's
  // own: 33.3 ms at half the display read as the area, seven refreshes' 32.4 at the most — 30 a
  // second. Seven refreshes less the 4.5 and two sways: room for 27.29 ms; six sixty-fourths up
  // draw 27.04.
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

test('a rung a step down left is climbed to again on new evidence alone, and with a sway more of room: its own cost’s noise never takes it back', () => {
  // 24 ms swaying by 1, a sway of 0.77, eight sixty-fourths under half the display beside 1.15 at
  // 120 Hz: four refreshes, the target 31.42, room for 30.65 ms. Seven sixty-fourths up draw 30.55
  // — past the room less a sway, 29.88, where a step down left that rung; six, 29.59; three, 26.80.
  const climbs = (left: Held) => {
    const seat = { max: HALF, rung: 8, period: HZ120, beside: 1.15 },
      g = guardOf(swayed(24, 1), seat, left)
    g.now = 0
    judgeGuard(g)
    g.now = 4000
    judgeGuard(g)
    return g
  }
  assert.equal(climbs({ left: Number.NaN }).rung, 1)
  assert.equal(climbs({ left: 1 }).rung, 2)
  // Left three sixty-fourths up at 27 ms and the same target: the time brought there, 26.80, is
  // no sway under it — the climb stops under it.
  const same = climbs({ left: 5, leftAt: 27, leftTarget: 31.4 })
  assert.deepEqual([same.rung, same.left], [6, 5])
  // Left at 28 ms, or at a target a sway under this one (a faster aim since given up): new
  // evidence, the rung taken again and forgotten.
  for (const left of [
    { left: 5, leftAt: 28, leftTarget: 31.4 },
    { left: 5, leftAt: 27, leftTarget: 30 },
  ]) {
    const g = climbs(left)
    assert.deepEqual([g.rung, Number.isNaN(g.left)], [2, true])
  }
})

test("the times of the images drawn before a step are no times of the guard's rung: its window counts its own alone", () => {
  // Brought to the rung by a power the cost does not go as, they read its middle and its sway
  // wrong: 33.0 ms beside the rung's own 31.2 set a sway of 1.8 and stepped the guard back down.
  const g = createScaleGuard(true)
  armGuard(g, undefined, { auto: false, min: STREET, max: STREET })
  g.reading.fresh = 0
  guardTimed(g, STREET * (1 + 6 / 64))
  assert.equal(g.reading.fresh, 0, 'the rung left')
  guardTimed(g, STREET)
  assert.equal(g.reading.fresh, 1, 'its own')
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
