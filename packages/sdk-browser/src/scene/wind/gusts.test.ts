// The wind's gusts and its state as a shader reads it (`gusts.ts`): drawn from a seed, smooth,
// advanced by the world's seconds whatever the steps, the image before kept beside this one.
import test from 'node:test'
import assert from 'node:assert/strict'

import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../sdk-core/src/contracts/windOptions.ts'
import { WindGusts, WorldWind } from './gusts.ts'
import { WIND } from './windWgsl.ts'
import { windStateOf } from './windAt.fixture.ts'

const DEFAULTS = resolveSettings(WIND_RULES, {})
/** A gust a second: many gusts in a few seconds of a test. */
const FREQUENCY = 1

/** The gust values of `gusts` sampled every `step` seconds over `seconds`. */
function sampled(gusts: WindGusts, seconds: number, step: number, frequency = FREQUENCY) {
  const values: number[] = []
  for (let t = 0; t < seconds; t += step) {
    gusts.advance(step, frequency)
    values.push(gusts.value)
  }
  return values
}

test('one seed draws the same gusts every run, another seed others', () => {
  const a = sampled(new WindGusts(7), 30, 1 / 16)
  assert.deepEqual(sampled(new WindGusts(7), 30, 1 / 16), a)
  assert.notDeepEqual(sampled(new WindGusts(8), 30, 1 / 16), a)
  assert.ok(maxOf(a) > 0.5, 'gusts came')
  assert.ok(a.includes(0), 'calms came between them')
  assert.ok(a.every((v) => v >= 0 && v <= 1))
})

test('a gust rises and falls with no jump: its value moves little over a short step', () => {
  const step = 1 / 1024
  const values = sampled(new WindGusts(3), 20, step)
  let largest = 0
  for (let i = 1; i < values.length; i++)
    largest = Math.max(largest, Math.abs(values[i]! - values[i - 1]!))
  // The steepest smooth step over the shortest rise (0.35 × 0.4 s) moves 1.5 / 0.14 a second.
  assert.ok(largest < (1.5 / 0.14) * step * 1.01, `largest change ${largest}`)
})

test('the gusts are a function of the seconds lived alone, not of how the steps cut them', () => {
  const whole = new WindGusts(11),
    fine = new WindGusts(11),
    uneven = new WindGusts(11)
  for (let k = 0; k < 8; k++) whole.advance(2, FREQUENCY)
  for (let k = 0; k < 16 * 64; k++) fine.advance(1 / 64, FREQUENCY)
  const cuts = [0.25, 1.5, 0.125, 0.5, 3, 0.625, 2, 0.875, 1, 0.125, 2, 1.5, 0.375, 0.125, 2]
  for (const cut of cuts) uneven.advance(cut, FREQUENCY)
  assert.equal(fine.time, 16)
  assert.equal(uneven.time, 16)
  assert.equal(fine.value, whole.value)
  assert.equal(uneven.value, whole.value)
  // Steps of no exact binary length meet within the rounding of their sum.
  const tenths = new WindGusts(11),
    once = new WindGusts(11)
  for (let k = 0; k < 123; k++) tenths.advance(0.1, FREQUENCY)
  once.advance(12.3, FREQUENCY)
  assert.ok(Math.abs(tenths.value - once.value) < 1e-9)
})

test('no gust comes while the frequency is 0; one under way ends as drawn', () => {
  const gusts = new WindGusts(5)
  assert.ok(sampled(gusts, 10, 1 / 8, 0).every((v) => v === 0))
  // Into a gust, then the frequency drops to 0: the gust finishes, no other follows.
  while (gusts.value === 0) gusts.advance(1 / 64, FREQUENCY)
  const after = sampled(gusts, 20, 1 / 64, 0)
  const end = after.indexOf(0)
  assert.ok(end > 0)
  assert.ok(after.slice(end).every((v) => v === 0))
})

test('a step of years at the most gusts a second ends at once, in a gust or a calm, and goes on', () => {
  const started = performance.now()
  const gusts = new WindGusts(13)
  gusts.advance(1e9, 10)
  assert.ok(gusts.value >= 0 && gusts.value <= 1)
  // Past the seconds a gust's length still adds to, the gusts still end.
  gusts.advance(1e17, 10)
  gusts.advance(1 / 60, 10)
  assert.ok(gusts.value >= 0 && gusts.value <= 1)
  assert.ok(performance.now() - started < 1000, 'no gust drawn one by one through the years')
  // The same steps make the same gusts.
  const a = new WindGusts(13),
    b = new WindGusts(13)
  a.advance(5e4, 10)
  b.advance(5e4, 10)
  assert.deepEqual(sampled(a, 5, 1 / 16, 10), sampled(b, 5, 1 / 16, 10))
})

test('a new frequency draws again the gust still to come from the step it is set at', () => {
  const rare = 0.01
  // A gust a hundred seconds on average: the first waits a minute on average.
  const gusts = new WindGusts(2)
  gusts.advance(1 / 60, rare)
  assert.equal(gusts.value, 0)
  // Ten a second now: one comes within a few seconds, not a minute later.
  assert.ok(maxOf(sampled(gusts, 3, 1 / 64, 10)) > 0, 'a gust came at the new frequency')
  // The same settings at the same steps draw the same gusts.
  const again = new WindGusts(2)
  again.advance(1 / 60, rare)
  const replay = new WindGusts(2)
  replay.advance(1 / 60, rare)
  assert.deepEqual(sampled(again, 3, 1 / 64, 10), sampled(replay, 3, 1 / 64, 10))
})

test("the wind's state: the image before kept beside this one, its drift the integral of its speed", () => {
  const wind = new WorldWind(1)
  const words = new Float32Array(WIND.words)
  wind.advance(DEFAULTS, 1 / 60)
  wind.write(words)
  // The first image stands for its own image before.
  assert.deepEqual(windStateOf(words, 'prev'), windStateOf(words, 'now'))
  const first = windStateOf(words, 'now')
  assert.deepEqual(first.direction, [1, 0])
  assert.equal(first.speed, 3)
  assert.equal(first.gustStrength, 0.5)
  assert.equal(first.invScale, Math.fround(1 / 30))
  assert.equal(first.offset[0], Math.fround(3 / 60 / 30))
  const turned = { ...DEFAULTS, windDirection: 90, windSpeed: 6 }
  wind.advance(turned, 0.5)
  wind.write(words)
  assert.deepEqual(windStateOf(words, 'prev'), first)
  const now = windStateOf(words, 'now')
  assert.ok(Math.abs(now.direction[0]) < 1e-7 && now.direction[1] === 1)
  // The swirls moved on from where they stood: along +X, then 6 × 0.5 / 30 cells along +Z.
  assert.equal(now.offset[0], first.offset[0])
  assert.ok(Math.abs(now.offset[1] - 0.1) < 1e-7)
  // Paused: the state stands, the image before reaches it.
  wind.advance(turned, 0)
  wind.write(words)
  assert.deepEqual(windStateOf(words, 'prev'), now)
  assert.deepEqual(windStateOf(words, 'now'), now)
})

test('the drift wraps by the lattice period and stays within it', () => {
  const wind = new WorldWind(1)
  const words = new Float32Array(WIND.words)
  const fast = { ...DEFAULTS, windDirection: 225, windSpeed: 100, windScale: 1 }
  for (let k = 0; k < 10; k++) wind.advance(fast, 1)
  wind.write(words)
  for (const c of windStateOf(words, 'now').offset) assert.ok(c >= 0 && c < 256, `${c}`)
})

test('the words are written where the call asks, after the words before it', () => {
  const wind = new WorldWind(1)
  wind.advance(DEFAULTS, 1)
  const out = new Float32Array(4 + WIND.words).fill(-1)
  wind.write(out, 4)
  assert.deepEqual([...out.subarray(0, 4)], [-1, -1, -1, -1])
  assert.equal(out[4 + WIND.at.now + 4], 3, 'the speed')
})
