// A held cadence tried faster again (`scaleRetry.ts`, `dynamicResolutionCadenceRetrySeconds`): a
// load held at full scale is drawn at one scale, so a fixed part that shrank under the same total
// time is never seen — the scale stayed at 40 images a second where a fresh start shows 60.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { createScaleControl } from './scaleControl.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'
import { controlOf, type Load, play, rateOf, SEEDS } from './scaleSteady.fixture.ts'

const RETRY_S = 20
/** 16.5 ms at full scale on a 120 Hz display: nearly all fixed, then half of it per pixel. */
const HELD: Load = { fixed: 16, perPixel: 0.5, refresh: HZ120 },
  FREED: Load = { fixed: 8, perPixel: 8.5, refresh: HZ120 }

const asked = (load: Load, seconds: number) => {
  const control = controlOf(load)
  control.rules.dynamicResolutionCadenceRetrySeconds = seconds
  return control
}

/** `HELD` played its run, then `FREED` its own, 3 % of noise on both, retried every `seconds`. */
function freed(seconds: number, seed: number) {
  const control = asked(HELD, seconds),
    clock = { now: 0, frame: 0 }
  play({ ...HELD, noise: 0.03, seed }, control, clock)
  return play({ ...FREED, noise: 0.03, seed }, control, clock)
}

test('a fixed part that shrank under the same total: 60 images a second once a try is made, on every seed, 40 for ever with none', () => {
  // The longest wait the failed tries before left: eight times the first.
  const from = 8 * RETRY_S * 1000 + 10_000,
    rate = (seconds: number, seed: number) => rateOf(freed(seconds, seed), from, HZ120)
  for (const seed of SEEDS) {
    const retried = rate(RETRY_S, seed)
    assert.ok(retried > 57, `seed ${seed}: ${retried} images a second retried`)
  }
  const never = rate(0, SEEDS[0])
  assert.ok(never < 42, `${never} images a second never retried`)
})

/** The times `run`'s scale left its most, ms into it, those within ten seconds one try. */
function dips(run: ReturnType<typeof play>) {
  const out: number[] = []
  for (const c of run.changes) {
    const at = c.at - run.start
    if (c.to < 0.99 && !(at - (out.at(-1) ?? -Infinity) < 10_000)) out.push(at)
  }
  return out
}

test('a load no try can make faster is lowered less and less often: each failed try doubles the wait, up to eight times the first', () => {
  const run = play(HELD, asked(HELD, RETRY_S)),
    late = dips(run).filter((at) => at > RETRY_S * 1000),
    waits = late.slice(1).map((at, i) => (at - late[i]) / (RETRY_S * 1000))
  assert.ok(late.length >= 5, `${late.length} tries: ${late}`)
  // A try takes a few seconds, so a wait is a little longer than its multiple, never shorter.
  waits.forEach((n, i) => {
    const least = Math.min(2 ** (i + 1), 8)
    assert.ok(n >= least && n < least + 0.25, `${waits}`)
  })
  assert.ok(rateOf(run, 60_000, HZ120) > 38, 'the cadence kept between the tries')
})

test('no try by default: a steady view keeps its scale, the run the one of a control that holds no setting', () => {
  const run = play(HELD, asked(HELD, 0)),
    plain = play(HELD)
  assert.deepEqual(run.scales, plain.scales)
  assert.deepEqual(
    dips(run).filter((at) => at > RETRY_S * 1000),
    [],
  )
})

/** The engine's own fraction on a page-scale drawing buffer at 120 Hz, aimed at its slowest frames
 *  (`dynamicResolutionFasterCadence`), retried every `seconds`; its load, at the display's half. */
function guarded(seconds: number) {
  const control = createScaleControl(undefined)
  control.fit(4112, 2294)
  control.rules.dynamicResolutionFasterCadence = true
  control.rules.dynamicResolutionCadenceRetrySeconds = seconds
  const clock = { now: 0, frame: 0 },
    random = mulberry32(1663)
  return (fixed: number, perPixel: number) =>
    simulate(
      control,
      12_000,
      { gpu: (s) => (fixed + perPixel * (2 * s) ** 2) * (0.99 + 0.02 * random()) },
      clock,
      HZ120,
    )
}

test('the engine’s own scale aimed at its slowest frames tries again too', () => {
  const last = (seconds: number) => {
    const load = guarded(seconds)
    load(8, 24)
    load(15.6, 0.4)
    const { cadences } = load(8, 8)
    return cadences.at(-1)
  }
  assert.equal(last(RETRY_S), 2)
})
