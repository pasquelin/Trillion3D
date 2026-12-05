// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`): the engine's own
// render scale aimed at the display's fastest whole cadence the 95th percentile of its GPU times
// holds. A cube on a floor took 14 ms of GPU an image, 17 ms at its 95th percentile, and was shown
// at 40 images a second on a 120 Hz display: the guard aimed at 30 on the mean.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createScaleControl } from './scaleControl.ts'
import { HZ120, simulate } from './scaleFit.fixture.ts'
import { createScaleTail, steerTail } from './scaleTail.ts'

/** The bench's page-scale drawing buffer: its default fraction is half the display, its floor
 *  √½ of it. */
const WIDTH = 4112,
  HEIGHT = 2294,
  FRACTION = 0.5,
  FLOOR = 0.5 * Math.SQRT1_2
/** 60 images a second's budget on the tail: two refreshes less the frame's margin. */
const SIXTY = 2 * HZ120 - 1

/** GPU times at the fraction of median `p50` and 95th percentile `p95`, ms, log-normal, from the
 *  seeded generator of `seed`, going as the area drawn: the same series on every run. */
function series(p50: number, p95: number, seed = 1663) {
  const random = mulberry32(seed),
    sigma = Math.log(p95 / p50) / 1.645
  return (s: number) => {
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
    return p50 * Math.exp(sigma * z) * (s / FRACTION) ** 2
  }
}

/** The 95th percentile of `list`. */
const p95Of = (list: number[]) => [...list].sort((a, b) => a - b)[Math.ceil(0.95 * list.length) - 1]

/** The guard's window alone on the drawing buffer, the settings' defaults. */
function guardWindow() {
  return {
    s: FRACTION,
    max: FRACTION,
    bounds: { min: FLOOR, max: FRACTION },
    rules: resolveSettings(DYNAMIC_RESOLUTION_RULES, {}),
    dynamic: { cost: { fixedMs: 0 } },
    aim: { tail: 0 },
    tail: createScaleTail(),
  }
}

/** `frames` GPU times of `gpu` read by the guard at 120 Hz; the times, scales and aims per frame. */
function run(w: ReturnType<typeof guardWindow>, gpu: (s: number) => number, frames: number) {
  const times: number[] = [],
    scales: number[] = [],
    aims: number[] = []
  for (let f = 0; f < frames; f++) {
    const s = w.s,
      ms = gpu(s)
    if (steerTail(w, ms, s, HZ120, 1, true)) w.s = w.tail.s
    times.push(ms)
    scales.push(s)
    aims.push(w.aim.tail)
  }
  return { times, scales, aims }
}

test('14 ms, 17 at the 95th percentile, at 120 Hz: the guard aims at 60 and lowers the scale until the tail holds its budget', () => {
  const w = guardWindow(),
    { times, scales, aims } = run(w, series(14, 17), 2400)
  assert.equal(w.aim.tail, 2, 'two refreshes: 60 images a second')
  assert.ok(w.s < FRACTION && w.s >= FLOOR, `${w.s}`)
  const last = times.slice(-600)
  assert.ok(p95Of(last) <= SIXTY, `${p95Of(last)} ms at the 95th percentile within ${SIXTY}`)
  assert.ok(minOf(scales) >= FLOOR, 'never under the floor')
  assert.ok(new Set(aims.slice(-1200)).size === 1, 'the aim held')
})

test('a cheap series: the guard aims at every refresh, 120 images a second, at the full fraction', () => {
  const w = guardWindow()
  run(w, series(4, 5), 1200)
  assert.equal(w.aim.tail, 1)
  assert.equal(w.s, FRACTION)
})

test('too heavy for 60 at a quarter of the pixels: the aim stays at 40, the scale given back', () => {
  const w = guardWindow()
  run(w, series(18, 21), 1200)
  assert.equal(w.aim.tail, 3)
  assert.equal(w.s, FRACTION)
})

test('the noise moves neither the aim nor the scale once settled, on every seed', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const w = guardWindow(),
      { scales, aims } = run(w, series(14, 17, seed), 4800)
    const settled = scales.slice(-2400)
    let changes = 0
    for (let i = 1; i < settled.length; i++) if (settled[i] !== settled[i - 1]) changes++
    assert.ok(changes <= 4, `seed ${seed}: ${changes} changes of the scale in 20 s`)
    let rises = 0
    for (let i = 1; i < settled.length; i++) if (settled[i] > settled[i - 1]) rises++
    assert.ok(rises <= 2, `seed ${seed}: ${rises} rises in 20 s`)
    assert.equal(new Set(aims.slice(-2400)).size, 1, `seed ${seed}: the aim held`)
  }
})

test('a cost that falls: the scale is given back slowly, a quarter of the way a change, a second apart', () => {
  const w = guardWindow()
  run(w, series(14, 17), 1200)
  const { scales } = run(w, series(10, 11), 2400)
  assert.ok(scales[60] < FRACTION, 'not at once')
  let last = -Infinity
  for (let i = 1; i < scales.length; i++)
    if (scales[i] > scales[i - 1]) {
      const rise = scales[i] - scales[i - 1]
      assert.ok(
        rise <= Math.max(0.25 * (FRACTION - scales[i - 1]), 0.02 * scales[i - 1]) + 1e-9,
        `a rise of ${rise} from ${scales[i - 1]}`,
      )
      assert.ok(i - last >= 128, `rises ${i - last} GPU times apart`)
      last = i
    }
  assert.equal(w.s, FRACTION)
  assert.equal(w.aim.tail, 2)
})

/** A controller of the engine's own fraction on the drawing buffer, the tail `on` or not. */
function guarded(on?: boolean) {
  const control = createScaleControl(undefined)
  control.fit(WIDTH, HEIGHT)
  control.rules.dynamicResolutionFrameTimeBudgetMs = 0
  if (on !== undefined) control.rules.dynamicResolutionFasterCadence = on
  return control
}

test('on the controller: the setting is off by default, and off the guard keeps the fraction at 14 ms as it did', () => {
  assert.equal(DYNAMIC_RESOLUTION_RULES.dynamicResolutionFasterCadence.default, false)
  const off = simulate(guarded(false), 1200, { gpu: series(14, 17) }),
    absent = simulate(guarded(), 1200, { gpu: series(14, 17) })
  assert.deepEqual(off, absent)
  assert.ok(off.scales.every((s) => s === FRACTION))
})

test('on the controller, read two images late: the scale comes down to the tail’s budget, the pace held to two refreshes, and back to the fraction once off', () => {
  const control = guarded(true),
    clock = { now: 0, frame: 0 },
    times: number[] = [],
    cost = series(14, 17),
    gpu = (s: number) => {
      const ms = cost(s)
      times.push(ms)
      return ms
    },
    { cadences } = simulate(control, 2400, { gpu }, clock)
  const s = control.wanted()
  assert.ok(s < FRACTION && s >= FLOOR, `${s}`)
  assert.ok(p95Of(times.slice(-600)) <= SIXTY, `${p95Of(times.slice(-600))}`)
  assert.ok(
    cadences.slice(-600).every((n) => n <= 2),
    'the pace no slower than two refreshes',
  )
  control.rules.dynamicResolutionFasterCadence = false
  simulate(control, 1200, { gpu: series(14, 17) }, clock)
  assert.equal(control.wanted(), FRACTION)
})
