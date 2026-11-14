// The render scale's aim (`scaleAim.ts`): the fewest whole refreshes whose interval holds what an
// image needs at the scale's floor, with the room its own sway asks, 30 images a second at the
// slowest. Its margin was two fixed tenths — the fit's headroom, then a tenth of a faster target
// free — on a weighed mean, the device's own work off each target: 22 ms of GPU beside 4.5 ms of
// it on a 216 Hz display took seven refreshes, 30 images a second, where six held them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aimAfter, createAimReading, slowestOf } from './scaleAim.ts'
import { HZ120, HZ144, HZ216, HZ60 } from './scaleFit.fixture.ts'
import { createDynamicResolution, recordFrame, weighCosts } from './dynamicResolution.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The aim after `needMs` at the scale's floor, its high one `swayMs` over it, read on sixteen
 *  images, from `aim`, on a refresh of `period` ms. */
function aimOf(needMs: number, aim: number, period = HZ120, swayMs = 0) {
  return aimAfter(Object.assign(createAimReading(), { needMs, swayMs, count: 16, period, aim }))
}

/** How the history `readingOf` makes is drawn: each image at `scale`, the bounds' floor `floor`
 *  (the scale itself unless said: a scale at its bound, no lower one to draw at), `cpuMs` of script
 *  a frame, `beside` ms of the device's own beside each image, a refresh of `period` ms, the
 *  over-budget headroom `late`, percent. */
type Drawn = {
  scale?: number
  floor?: number
  cpuMs?: number
  beside?: number
  period?: number
  late?: number
}

/** The history of the GPU times `times` drawn as `drawn` says, and the aim's reading of it, as
 *  the controller reads it (`weighCosts`); `next(ms)` records one more image and reads again. */
function readingOf(times: readonly number[], drawn: Drawn = {}) {
  const { scale = 1, floor = scale, cpuMs = 0, beside = 0, period = HZ120, late = 0 } = drawn
  const h = createDynamicResolution(),
    rules = resolveSettings(DYNAMIC_RESOLUTION_RULES, {
      dynamicResolutionOverBudgetHeadroomPercent: late,
    }),
    f = {
      ...{ s: scale, bounds: { min: floor, max: 1 }, edge: 1, edgeBudgetMs: 0, edgeMin: 0.3 },
      ...{ vsm: 1, vsmBudgetMs: 0, cpuMs, rules },
    },
    reading = Object.assign(createAimReading(), { beside, period })
  h.ignore = 0
  for (const ms of times) recordFrame(h, f, ms, scale)
  weighCosts(h, f, reading)
  const next = (ms: number, at = scale) => {
    recordFrame(h, f, ms, at)
    weighCosts(h, f, reading)
    return reading
  }
  return { reading, next }
}

/** `count` GPU times of `ms` swaying by `amplitude` ms frame to frame. */
const swayed = (ms: number, amplitude: number, count = 16) =>
  Array.from({ length: count }, (_, k) => ms + amplitude * Math.sin(k))

test('the slowest aim is the slowest whole divisor of the refresh at 30 images a second or more', () => {
  const at = (hz: number) => slowestOf({ period: 1000 / hz })
  assert.deepEqual(
    [120, 60, 144, 165, 90, 240, 59.94, 50, 216].map(at),
    [4, 2, 4, 5, 3, 8, 2, 1, 7],
    '120 Hz: 30 a second; 144: 36; 165: 33; 216: 30.9; a 59.94-Hz refresh is a 60-Hz one; 50 Hz: every one',
  )
})

test('the aim is the fewest refreshes whose interval holds the need and its sway, 30 images a second at the slowest', () => {
  assert.equal(aimOf(31.5, 1), 4, '31.5 ms at 120 Hz: 30 a second')
  assert.equal(aimOf(22, 1), 3, '22 ms: 40 a second')
  assert.equal(aimOf(7, 1), 1, 'the refresh held: the display’s own rate')
  assert.equal(aimOf(40, 1), 4, 'past 30 a second: 30, the pace taking the rest')
  assert.equal(aimOf(31.5, 1, HZ60), 2, '31.5 ms at 60 Hz: 30 a second')
  assert.equal(aimOf(14, 1, HZ60), 1, '14 ms at 60 Hz: 60 a second')
  assert.equal(aimOf(Number.NaN, 3), 3, 'a need not read keeps the aim')
  // No share of the interval: a steady need fits it to the timer's grain.
  assert.equal(aimOf(16.5, 1), 2, '16.5 ms in two refreshes’ 16.67')
  assert.equal(aimOf(16.6, 1), 3, 'not 16.6: under the timer’s grain of it')
  assert.equal(aimOf(15, 1, HZ120, 2), 3, '15 ms whose high one passes 16.67: three')
})

test("the boss's frame on a 216 Hz display: 22 ms of GPU and 3.8 of script hold five refreshes, six behind 4.5 ms of the device's own", () => {
  // 22 ms swaying by 0.4 frame to frame, at a scale with none under it (at its bound, or the
  // guard's rung): its middle 22.1 ms, its high one 22.4. Seven refreshes were 32.4 ms; five
  // hold 23.15, 43 images a second.
  const times = swayed(22, 0.4),
    bound = readingOf(times, { period: HZ216, cpuMs: 3.8 }).reading
  assert.ok(Math.abs(bound.needMs - 22.11) < 0.01, `${bound.needMs}`)
  assert.ok(Math.abs(bound.swayMs - 0.285) < 0.01, `${bound.swayMs}`)
  assert.equal(aimAfter({ ...bound, aim: 7 }), 5, 'from seven: five, 43 a second')
  assert.equal(aimAfter({ ...bound, aim: 5 }), 5, 'kept')
  // What the device runs beside each image counts in each interval: 26.6 ms, six, 36 a second.
  const beside = readingOf(times, { period: HZ216, cpuMs: 3.8, beside: 4.5 }).reading
  assert.equal(aimAfter({ ...beside, aim: 7 }), 6, 'from seven: six')
  assert.equal(aimAfter({ ...beside, aim: 5 }), 6, 'from five, at once')
  // A sway of a millisecond holds five, but turns from seven to six alone: a second sway free.
  assert.equal(aimOf(22.1, 7, HZ216, 1), 6, 'from seven')
  assert.equal(aimOf(22.1, 5, HZ216, 1), 5, 'kept at five')
})

test('one need at 60, 120, 144 and 216 Hz: the fastest whole interval that holds it', () => {
  const rates = (ms: number) =>
    [HZ60, HZ120, HZ144, HZ216].map((period) => aimOf(ms, slowestOf({ period }), period, 0.3))
  // 22 ms: 30, 40, 36 and 43.2 images a second; 16 ms: 60, 60, 48 and 54.
  assert.deepEqual(rates(22), [2, 3, 4, 5])
  assert.deepEqual(rates(16), [1, 2, 3, 4])
})

test("what an image needs counts the device's own work beside it, the script's time where longer, and the budget's over-budget share", () => {
  // 22 ms at the floor beside 4 ms of the device's own: 26 ms, four refreshes of 120 Hz.
  assert.equal(aimAfter(readingOf([22], { beside: 4 }).reading), 4)
  assert.equal(aimAfter(readingOf([18], { beside: 4 }).reading), 3)
  // 10 ms of GPU behind 20 of script: the script's 20, three refreshes; its GPU alone held two.
  assert.equal(aimAfter(readingOf(swayed(10, 0), { cpuMs: 20 }).reading), 3)
  assert.equal(aimAfter(readingOf(swayed(10, 0)).reading), 2)
  // 14 ms of GPU where a frame is over at four fifths of its budget: 17.5 ms, three.
  assert.equal(aimAfter(readingOf([14], { late: 20 }).reading), 3)
  assert.equal(aimAfter(readingOf([14]).reading), 2)
})

test('a lone hitch moves no aim: the middle need and the high one of fifteen in sixteen', () => {
  const { reading } = readingOf([...swayed(6, 0, 15), 60])
  assert.equal(reading.needMs, 6)
  assert.equal(reading.swayMs, 0)
  assert.equal(aimAfter(reading), 1, 'a 60-ms image among fifteen of 6 ms: the refresh')
})

/** The aim and its turns over 400 images of `centre` ms ±5 % frame to frame at 120 Hz, from `aim`,
 *  each read as it comes. */
function swaying(centre: number, aim: number) {
  const { next } = readingOf([])
  let turns = 0
  for (let k = 0; k < 400; k++) {
    const reading = next(centre * (1 + 0.05 * Math.sin(k)))
    reading.aim = aim
    const after = aimAfter(reading)
    if (after !== aim) turns++
    aim = after
  }
  return [aim, turns]
}

test('a need swaying ±5 % about an interval turns the aim once, never back: the band between is its sway', () => {
  // About two refreshes' 16.67 ms: three, at once, and never two again.
  assert.deepEqual(swaying(2 * HZ120, 2), [3, 1])
  assert.deepEqual(swaying(2 * HZ120, 3), [3, 0])
  // 15.8 ms ±5 %: its high one holds two, not with a second sway free — two kept, three kept.
  assert.deepEqual(swaying(15.8, 2), [2, 0])
  assert.deepEqual(swaying(15.8, 3), [3, 0])
  // 15.2 ms ±5 %: two with a second sway free, once five images are read; then kept.
  assert.deepEqual(swaying(15.2, 3), [2, 1])
})

// The floor's cost was read from a scale above it by the area alone: an image whose shadows and
// fields fall with none of it read the floor short, and an aim taken on that came back at once.
test("the floor's need is read by the power of the scale the history's times go as", () => {
  const { reading, next } = readingOf([16, 16, 16, 16], { scale: 0.8, floor: 0.5 })
  // One scale: nothing learnt, the area's power kept.
  assert.equal(reading.exponent, 2)
  assert.ok(Math.abs(reading.needMs - 6.25) < 1e-9, `${reading.needMs}: 16 ms by the area`)
  // 20 ms per unit of scale, at 0.8 and at 0.5 in turn: the time goes as the scale itself.
  for (let k = 0; k < 8; k++) next(k % 2 ? 16 : 10, k % 2 ? 0.8 : 0.5)
  assert.ok(Math.abs(reading.exponent - 1) < 1e-9, `${reading.exponent}`)
  assert.ok(Math.abs(reading.needMs - 10) < 1e-9, `${reading.needMs}`)
  // Read so, 10 ms at the floor holds no faster aim than two refreshes; the area's power read 6.25.
  assert.equal(aimOf(reading.needMs, 2), 2)
  assert.equal(aimOf(6.25, 2), 1)
})
