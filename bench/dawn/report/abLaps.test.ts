import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  difference,
  fastestPasses,
  lapOrder,
  lapSegment,
  lapSlowness,
  steadyLaps,
  verdictRows,
  verdictWord,
  type Lap,
  type Side,
} from './abLaps.ts'
import type { FrameRecord } from '../capture/frames.ts'
import { COUNTS, type Counts } from '../capture/captureGpu.ts'
import type { NotWhole } from '../capture/frameGpu.ts'
import { emptyWork } from '../passes/passWorkHooks.ts'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'

/** `n` times about `base`, a seeded noise of `amp` wide, the same on every run. */
const times = (base: number, n: number, seed: number, amp = 0.2) => {
  const next = lcgRandom(seed)
  return Array.from({ length: n }, () => base + (next() - 0.5) * amp)
}

test('the laps go A B B A, round after round: each side as many laps, the B laps side by side', () => {
  assert.deepEqual(lapOrder(1), ['A', 'B', 'B', 'A'])
  assert.deepEqual(lapOrder(2), ['A', 'B', 'B', 'A', 'A', 'B', 'B', 'A'])
  for (const rounds of [1, 2, 5]) {
    const order = lapOrder(rounds)
    for (const side of ['A', 'B'] as const)
      assert.equal(order.filter((s) => s === side).length, 2 * rounds)
    // A drift that grows with the lap's rank falls on both sides alike: their mean ranks match.
    const rank = (side: Side) =>
      order.flatMap((s, i) => (s === side ? [i] : [])).reduce((a, b) => a + b, 0)
    assert.equal(rank('A'), rank('B'))
  }
})

test('the floor is the 99.9 % half-interval the spread of each side’s laps gives', () => {
  // Means 2 and 3, each lap one from its side's mean: a pooled deviation of √2 on 2 degrees of
  // freedom, a quantile of 31.599 and √(1/2 + 1/2): 31.599 · √2.
  const d = difference([1, 3], [2, 4])!
  assert.deepEqual([d.aMs, d.bMs, d.diffMs], [2, 3, 1])
  assert.ok(Math.abs(d.floorMs - 31.599 * Math.SQRT2) < 1e-9, `${d.floorMs}`)
  assert.equal(d.inside, true)
  // Four laps a side, each one from its side's mean: 8 squares on 6 degrees of freedom, a quantile
  // of 5.959 and √(1/4 + 1/4).
  const e = difference([9, 11, 9, 11], [19, 21, 19, 21])!
  assert.ok(Math.abs(e.floorMs - 5.959 * Math.sqrt(8 / 6) * Math.SQRT1_2) < 1e-9, `${e.floorMs}`)
  assert.deepEqual([e.diffMs, e.inside], [10, false])
})

test('the floor reads each side’s laps about their own mean, never the gap between the sides', () => {
  // Laps that agree to the digit on each side: no noise, so 2 ms between the sides is no noise.
  const d = difference([10, 10, 10, 10], [12, 12, 12, 12])!
  assert.deepEqual([d.floorMs, d.inside], [0, false])
  // Equal sides with no spread: nothing moved.
  assert.equal(difference([5, 5], [5, 5])!.inside, true)
})

test('two sides of one time are inside the noise, a side shifted past the noise is not, signed', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const d = difference(times(12, 4, seed), times(12, 4, seed + 1000))!
    assert.equal(d.inside, true, `seed ${seed}: ${d.diffMs} against ${d.floorMs}`)
    assert.equal(verdictWord(d), 'inside the noise')
  }
  const faster = difference(times(12, 4, 7), times(11, 4, 8))!
  assert.deepEqual([faster.inside, verdictWord(faster)], [false, 'B FASTER'])
  assert.ok(Math.abs(faster.diffMs + 1) < 0.2)
  assert.equal(verdictWord(difference(times(12, 4, 7), times(13, 4, 8))!), 'B SLOWER')
})

test('a side with fewer than two laps that gave a number has no difference', () => {
  assert.equal(difference([1, Number.NaN], [1, 2]), null)
  assert.equal(difference([1, 2], [3]), null)
})

/** Laps in `lapOrder(rounds)`, one segment, the frame and two passes at `ms` per side plus noise. */
function laps(rounds: number, ms: Record<Side, { frame: number; cut: number; light: number }>) {
  return lapOrder(rounds).map((side, i): Lap => ({
    side,
    loads: [i, i],
    tries: 1,
    segments: [
      {
        name: 'move',
        unread: null,
        gpuP50: times(ms[side].frame, 1, i + 1)[0],
        gpuP95: times(ms[side].frame + 2, 1, i + 50)[0],
        cpuP50: 3,
        cpuP95: 4,
        passes: {
          cut: times(ms[side].cut, 1, i + 100, 0.01)[0],
          light: times(ms[side].light, 1, i + 200, 0.01)[0],
          ...(side === 'B' ? { planted: 0.4 } : {}),
        },
      },
    ],
  }))
}

test('the verdict holds the frame’s rows always, and a pass’s only where it moved', () => {
  const same = verdictRows(
    laps(2, { A: { frame: 12, cut: 1, light: 2 }, B: { frame: 12, cut: 1, light: 2 } }),
  )
  assert.deepEqual(
    same.filter((r) => !r.pass).map((r) => [r.segment, r.row, r.inside]),
    [
      ['move', 'frame GPU p50', true],
      ['move', 'frame GPU p95', true],
    ],
  )
  // The pass only B runs moved; the others did not and are no row.
  assert.deepEqual(
    same.filter((r) => r.pass).map((r) => r.row),
    ['planted'],
  )
  const planted = same.find((r) => r.row === 'planted')!
  assert.deepEqual([planted.aMs, planted.bMs, planted.inside], [0, 0.4, false])
})

test('a cost planted into one pass is found there and in the frame, its sign and its size', () => {
  const rows = verdictRows(
    laps(2, { A: { frame: 12, cut: 1, light: 2 }, B: { frame: 12.9, cut: 1.9, light: 2 } }),
  )
  const cut = rows.find((r) => r.row === 'cut')!
  const frame = rows.find((r) => r.row === 'frame GPU p50')!
  for (const row of [cut, frame]) {
    assert.equal(verdictWord(row), 'B SLOWER', `${row.row}: ${row.diffMs} against ${row.floorMs}`)
    assert.ok(Math.abs(row.diffMs - 0.9) < 0.15, `${row.row}: ${row.diffMs}`)
  }
  assert.equal(
    rows.find((r) => r.row === 'light'),
    undefined,
  )
})

test('a lap the GPU ran slower on every pass is unsteady and left out; a switch that moves a few passes is not', () => {
  const played = laps(2, {
    A: { frame: 12, cut: 1, light: 2 },
    B: { frame: 12.9, cut: 1.9, light: 2 },
  })
  // More passes, untouched by the switch: the median reads the GPU, not the switch.
  for (const lap of played)
    for (const segment of lap.segments)
      for (const k of [1, 2, 3, 4]) segment.passes[`still ${k}`] = 0.5 * k
  assert.equal(steadyLaps(played).length, played.length)
  // The fourth lap ran on a GPU twice as slow: every pass twice its time.
  const slow = played[3]
  for (const segment of slow.segments)
    for (const pass of Object.keys(segment.passes)) segment.passes[pass] *= 2
  const fastest = fastestPasses(played)
  assert.ok(Math.abs(lapSlowness(slow, fastest) - 2) < 0.05, `${lapSlowness(slow, fastest)}`)
  assert.ok(lapSlowness(played[0], fastest) < 1.05)
  const kept = steadyLaps(played)
  assert.deepEqual(
    kept.map((lap) => lap.loads),
    played.filter((lap) => lap !== slow).map((lap) => lap.loads),
  )
})

test('a segment the GPU ran slow leaves its lap’s other segments in the verdict', () => {
  const played = laps(2, { A: { frame: 12, cut: 1, light: 2 }, B: { frame: 12, cut: 1, light: 2 } })
  for (const lap of played) lap.segments.push({ ...lap.segments[0], name: 'back' })
  played[2].segments[1] = {
    ...played[2].segments[1],
    passes: Object.fromEntries(
      Object.entries(played[2].segments[1].passes).map(([k, v]) => [k, v * 3]),
    ),
  }
  const kept = steadyLaps(played)
  assert.deepEqual(
    kept.map((lap) => lap.segments.map((s) => s.name).join()),
    [
      'move,back',
      'move,back',
      'move',
      'move,back',
      'move,back',
      'move,back',
      'move,back',
      'move,back',
    ],
  )
  assert.ok(lapSlowness(played[2], fastestPasses(played)) > 2.5)
  // The back segment's verdict reads B's three steady laps left, and A's four.
  const back = verdictRows(kept).find((r) => r.segment === 'back' && r.row === 'frame GPU p50')!
  assert.equal(back.inside, true)
})

test('a lap’s segment with no GPU time to read is absent from its rows, never a time of 0', () => {
  const played = laps(2, { A: { frame: 12, cut: 1, light: 2 }, B: { frame: 12, cut: 1, light: 2 } })
  const [first, ...others] = played.filter((lap) => lap.side === 'B')
  first.segments[0] = {
    ...first.segments[0],
    unread: 'no frame read whole',
    gpuP50: Number.NaN,
    gpuP95: Number.NaN,
    passes: {},
  }
  const rows = verdictRows(played)
  // B's frame reads its three laps read.
  const gpu = rows.find((r) => r.row === 'frame GPU p50')!
  const read = others.map((lap) => lap.segments[0].gpuP50)
  assert.ok(Math.abs(gpu.bMs - read.reduce((s, v) => s + v, 0) / read.length) < 1e-9)
  // B's planted pass reads 0.4 in each of them, past A's 0: the fourth read as 0 would spread B's
  // laps until the cost hid inside the noise.
  const planted = rows.find((r) => r.row === 'planted')!
  assert.equal(planted.aMs, 0)
  assert.ok(Math.abs(planted.bMs - 0.4) < 1e-9, `${planted.bMs}`)
  assert.equal(planted.inside, false)
})

/** A drawn frame of one pass, the cut, `gpuMs` long: `notWhole` why its union is not its GPU
 *  time, `heldOn` the answer it was held empty on. */
const frameOf = (
  gpuMs: number,
  notWhole: NotWhole | null = null,
  heldOn: string | null = null,
): FrameRecord => ({
  drawn: true,
  frame: null,
  gpu: {
    passes: [
      {
        label: 'Trillion3D cut',
        kind: 'compute',
        ms: gpuMs,
        spanMs: gpuMs,
        gapMs: 0,
        beginMs: 0,
        state: 'ok',
        dropped: null,
        work: emptyWork(),
      },
    ],
    unionMs: gpuMs,
    gapMs: 0,
    windowMs: gpuMs,
    notWhole,
  },
  cpuMs: 1,
  wallMs: gpuMs,
  loopMs: 1,
  counts: Object.fromEntries(COUNTS.map((key) => [key, 0])) as Counts,
  engineCpuMs: null,
  engineGpuMs: null,
  sample: null,
  counters: {},
  heldOn,
  programs: [],
})

test('a lap’s segment says why it has no GPU time to read: held a frame empty, drew none, read none whole', () => {
  assert.deepEqual(lapSegment('move', [frameOf(2), frameOf(3), frameOf(4)]), {
    name: 'move',
    unread: null,
    gpuP50: 3,
    gpuP95: 4,
    cpuP50: 1,
    cpuP95: 1,
    passes: { cut: 3 },
  })
  const none = { gpuP50: Number.NaN, gpuP95: Number.NaN, passes: {} }
  const halves = [frameOf(2, { cause: 'engine' }), frameOf(3, { cause: 'half', pass: 'cut' })]
  assert.deepEqual(lapSegment('move', halves), {
    name: 'move',
    unread: 'no frame read whole',
    cpuP50: 1,
    cpuP95: 1,
    ...none,
  })
  // A frame held empty: the segment's times are not to be read, its CPU's neither.
  assert.deepEqual(lapSegment('move', [frameOf(2), frameOf(3, null, 'pipelines')]), {
    name: 'move',
    unread: 'held a frame empty',
    cpuP50: Number.NaN,
    cpuP95: Number.NaN,
    ...none,
  })
  assert.equal(lapSegment('move', [{ ...frameOf(2), drawn: false }]).unread, 'drew no frame')
})
