// The guard on its slowest frames (`scaleTail.ts`, `dynamicResolutionFasterCadence`) on what a page does beside a steady load: a slow
// image now and then, a load that slides or doubles, a slow image as the page opens. Slow images one in 12 to 20 moved the scale without
// end, for as many images a second and up to 42 % of the pixels lost, each change dropping the view probes' history (#1663).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { FRAME_MARGIN_MS } from '../framePaceLaw.ts'
import { simulate } from './scaleFit.fixture.ts'
import type { Load } from './scaleLoads.fixture.ts'
import { FRACTION, guardedControl, guardRun, guardWindow } from './scaleTail.fixture.ts'

/** `frames` images of the load `cost(i)` tells, up to 4 % of noise, image `i` taking `slow(i)` times as long, the setting `on` or
 *  not and a try made again after `retry` seconds: the refreshes each is shown and its scale. */
function played(
  on: boolean,
  frames: number,
  cost: (i: number) => Load,
  { slow = (_i: number): number => 1, seed = 1, retry = 0 } = {},
) {
  const control = guardedControl(),
    random = mulberry32(seed)
  control.rules.dynamicResolutionFasterCadence = on
  control.rules.dynamicResolutionCadenceRetrySeconds = retry
  const gpu = (s: number, i: number) => {
    const [fixed, part] = cost(i)
    return (fixed + part * (s / FRACTION) ** 2) * (0.96 + 0.08 * random()) * slow(i)
  }
  const run = simulate(control, frames, { gpu, other: () => FRAME_MARGIN_MS })
  return { scales: run.scales, refreshes: run.shown.map((n, i) => Math.max(n, run.cadences[i]!)) }
}

const changesOf = (scales: number[]) => scales.filter((s, i) => i > 0 && s !== scales[i - 1]).length

/** Slow images one in `every`, `times` as long, and the loads they come on. */
const PEAKS = [
  [12, 1.4],
  [16, 2],
  [20, 1.5],
] as const
const LOADS: Load[] = [
  [4, 2],
  [12, 2],
  [16, 2],
  [6, 8],
  [20, 3],
  [0, 14],
]

// One load is on the edge: 6 + 8 ms, its slow images at the budget of 40 images a second once the scale is lowered. The noise holds
// that cadence for thousands of images, then loses it, and each loss is tried again.
test('a slow image in 12, 16 or 20 on a steady load: the scale stands once settled but for one try, no image slower than with the setting off', () => {
  for (const [every, times] of PEAKS)
    for (const load of LOADS)
      for (let seed = 1; seed <= 2; seed++) {
        const play = (on: boolean) =>
          played(on, 12_000, () => load, { slow: (i) => (i % every ? 1 : times), seed })
        const off = play(false),
          on = play(true),
          of = `one in ${every} at ${times}, ${load.join(' + ')} ms, seed ${seed}`
        // The tries fall near images 600, 1700, 3800 and 8100, each a scale to fit, the least one, the one given back.
        const edge = every === 16 && load[0] === 6,
          changes = changesOf(on.scales.slice(4500))
        assert.ok(changes <= (edge ? 10 : 3), `${of}: ${changes} changes`)
        const last = (list: number[]) => mean(list.slice(4000)),
          slower = last(on.refreshes) / last(off.refreshes)
        assert.ok(slower <= 1.02, `${of}: ${slower} times as long`)
        if (slower > 0.98)
          assert.ok(
            last(on.scales) >= (edge ? 0.9 : 0.95) * last(off.scales),
            `${of}: ${last(on.scales)}`,
          )
      }
})

test('whatever the steady load and its slow images, the changes of the scale are bounded, and one try is left in the end', () => {
  for (const [every, times] of [[1e9, 1], [8, 1.3], ...PEAKS, [30, 1.5]] as const)
    for (const fixed of [0, 8, 16, 24])
      for (const part of [4, 14]) {
        const as = { slow: (i: number) => (i % every ? 1 : times) },
          { scales } = played(true, 9000, () => [fixed, part], as),
          off = played(false, 9000, () => [fixed, part], as).scales
        const of = `one in ${every}, ${fixed} + ${part} ms`,
          all = changesOf(scales) - changesOf(off),
          late = changesOf(scales.slice(5000)) - changesOf(off.slice(5000))
        assert.ok(all <= 16, `${of}: ${all} changes more than off`)
        assert.ok(late <= 3, `${of}: ${late} more past image 5000`)
      }
})

test('a load that slides down ends no slower than with the setting off, and tried again in the cadence of a page opened on it', () => {
  for (const load of [
    [10, 16],
    [13, 12],
    [16, 8],
    [26, 8],
  ] as Load[])
    for (let seed = 1; seed <= 4; seed++) {
      const slid = (i: number): Load => {
        const k = 1 + (2 / 3) * Math.min(1, Math.max(0, (2500 - i) / 1250))
        return [load[0] * k, load[1] * k]
      }
      const last = (on: boolean, cost: (i: number) => Load, retry = 0) =>
        mean(played(on, 8000, cost, { seed, retry }).refreshes.slice(-1500))
      const of = `${load.join(' + ')} ms, seed ${seed}`,
        off = last(false, slid),
        fresh = last(true, () => load)
      assert.ok(last(true, slid) <= off * 1.02, `${of}, off ${off}`)
      assert.ok(last(true, slid, 5) <= fresh * 1.05, `${of}, fresh ${fresh}`)
    }
})

test('a load that doubles right after a rise is met as with the setting off', () => {
  for (const [fixed, part] of [
    [4, 16],
    [10, 10],
  ] as Load[]) {
    const light = (i: number): Load => (i < 1500 ? [1.6 * fixed, 1.6 * part] : [fixed, part])
    const { scales } = played(true, 6000, light)
    const rise = scales.findIndex((s, i) => i > 1500 && s > scales[i - 1]!)
    assert.ok(rise > 0, 'a rise')
    for (const wait of [0, 20, 40]) {
      const at = rise + wait,
        cost = (i: number): Load => (i < at ? light(i) : [2 * fixed, 2 * part]),
        over = (on: boolean) => mean(played(on, at + 80, cost).refreshes.slice(at))
      const on = over(true),
        off = over(false)
      assert.ok(on <= off * 1.03, `${fixed} + ${part} ms, ${wait} images after: ${on}, ${off} off`)
    }
  }
})

test('each rise taken back doubles the wait before the next, up to 8192 images', () => {
  const w = guardWindow()
  guardRun(w, (s) => 66 * s * s, 400)
  const held = w.s
  assert.ok(held < FRACTION, 'lowered for 60 images a second')
  // Room is read at the scale held; any pixel more passes the budget.
  const { scales } = guardRun(w, (s) => (s > held ? 16 : 12), 60_000)
  const rises = scales.flatMap((s, i) => (i > 0 && s > scales[i - 1]! ? [i] : [])),
    waits = rises.slice(1).map((at, i) => at - rises[i]!)
  assert.ok(waits.length >= 6, `${waits}`)
  waits.forEach((n, i) => assert.ok(n >= 512 * Math.min(2 ** i, 16), `${waits}`))
  assert.ok(waits.at(-1)! < 8192 + 256, `${waits}`)
})

test('one slow image as the page opens lowers nothing', () => {
  for (const load of [
    [4, 10],
    [0, 14],
    [0, 6],
  ] as Load[])
    for (const at of [3, 10, 15, 25, 47]) {
      const play = (slow: (i: number) => number) => played(true, 1500, () => load, { slow }).scales
      const lost =
        mean(play((i) => (i === at ? 7 : 1)).map((s) => s * s)) /
        mean(play(() => 1).map((s) => s * s))
      assert.ok(lost > 0.98, `${load.join(' + ')} ms, slow at ${at}: ${lost} of the pixels`)
    }
})

test('a rise under the change threshold is made where it reaches the most the scale may be', () => {
  const control = guardedControl(),
    clock = { now: 0, frame: 0 }
  Object.assign(control.rules, {
    dynamicResolutionFasterCadence: true,
    dynamicResolutionChangePercentThreshold: 20,
  })
  const play = (fixed: number, part: number) =>
    simulate(control, 4000, { gpu: (s) => fixed + part * (s / FRACTION) ** 2 }, clock)
  play(3, 14)
  assert.ok(control.wanted() < FRACTION, 'lowered for 60 images a second')
  play(3, 10)
  assert.equal(control.wanted(), FRACTION)
})

/** The refreshes an image of a steady load is shown in the end, its cost changed by `slow`. */
const endsAt = (load: Load, slow?: (i: number) => number) =>
  mean(played(true, 8000, () => load, { slow }).refreshes.slice(-1500))

test('a burst of slow images takes the faster cadence for a while, never for good', () => {
  for (const load of [
    [2, 16],
    [0, 14],
    [4, 12],
    [8, 9],
  ] as Load[]) {
    const steady = endsAt(load)
    for (const [images, times] of [
      [8, 1.3],
      [24, 1.5],
      [300, 1.5],
    ] as const) {
      const after = endsAt(load, (i) => (i >= 2000 && i < 2000 + images ? times : 1))
      assert.ok(
        after < steady + 0.05,
        `${load.join(' + ')} ms, ${images} at ${times}: ${after}, ${steady} with none`,
      )
    }
  }
})

const wave = (share: number) => (i: number) => 1 + share * Math.sin((2 * Math.PI * i) / 400)

for (const [name, slow] of [
  ['a load that waves by 5 %', wave(0.05)],
  ['a load that waves by 10 %', wave(0.1)],
  ['one image in 700 at 9 times its cost', (i: number) => (i % 700 === 699 ? 9 : 1)],
] as const)
  test(`${name}: tries ever fewer, no image slower than with the setting off`, () => {
    for (const load of [
      [16, 2],
      [24, 4],
      [12, 6],
    ] as Load[]) {
      const play = (on: boolean) => {
        const { scales, refreshes } = played(on, 12_000, () => load, { slow })
        return { changes: changesOf(scales.slice(2000)), refreshes: mean(refreshes.slice(2000)) }
      }
      const on = play(true),
        off = play(false),
        of = `${load.join(' + ')} ms: ${JSON.stringify({ on, off })}`
      assert.ok(on.changes <= off.changes + 9, of)
      assert.ok(on.refreshes <= 1.02 * off.refreshes, of)
    }
  })

test('a load that falls at once is met as soon as with the setting off, whenever it falls', () => {
  for (const [heavy, light] of [
    [
      [24, 4],
      [4, 8],
    ],
    [
      [24, 4],
      [0, 14],
    ],
    [
      [22, 6],
      [6, 6],
    ],
  ] as [Load, Load][])
    for (const at of [1000, 1017, 1040, 1063, 6000, 6017]) {
      const over = (on: boolean) =>
        played(on, at + 300, (i) => (i < at ? heavy : light))
          .refreshes.slice(at)
          .reduce((sum, n) => sum + n, 0)
      const on = over(true),
        off = over(false)
      assert.ok(on <= off + 5, `${heavy} > ${light} ms at ${at}: ${on} refreshes, ${off} off`)
    }
})

test('a wait begins again after a cadence held long, a rise held with it, not after one just come', () => {
  const load = (fixed: number, part: number) => (s: number) => fixed + part * (s / FRACTION) ** 2
  const risen = guardWindow()
  for (const part of [16, 14.6, 14, 13.4, 12.8]) guardRun(risen, load(2, part), 6000)
  assert.ok(risen.tail!.s > 0.49, `${risen.tail!.s}`)
  guardRun(risen, load(9, 20), 220)
  assert.equal(risen.tail!.wait, 512)
  const come = guardWindow()
  guardRun(come, load(24.4, 0.1), 9000)
  const { wait } = come.tail!
  guardRun(come, load(23.5, 0.1), 200)
  assert.equal(come.tail!.k, 3)
  guardRun(come, load(24.4, 0.1), 60)
  assert.equal(come.tail!.k, 4)
  assert.ok(come.tail!.wait >= wait && wait > 512, `${wait}, then ${come.tail!.wait}`)
})
