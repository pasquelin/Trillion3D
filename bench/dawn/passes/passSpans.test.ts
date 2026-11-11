import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Counts } from '../machine/device.ts'
import type { FrameRecord } from '../capture/frames.ts'
import { misreadOf } from '../report/bottlenecks.ts'
import { benchPasses, passTotals } from './benchPasses.ts'
import { readPasses } from './passSpans.ts'
import { emptyWork } from './passWorkHooks.ts'

/** A frame whose passes, in encoding order, ran from their begin to their end (ms). */
function frameOf(spans: readonly [label: string, begin: number, end: number][]): FrameRecord {
  const ns = (ms: number) => BigInt(Math.round(1e6 + ms * 1e6))
  const stamps = spans.flatMap(([, begin, end]) => [ns(begin), ns(end)])
  const passes = spans.map(([label], k) => ({
    label,
    kind: 'compute' as const,
    at: 2 * k,
    ...emptyWork(),
    calls: 1,
  }))
  return {
    drawn: true,
    frame: null,
    gpu: readPasses(stamps, passes, true),
    cpuMs: 1,
    wallMs: 1,
    loopMs: 1,
    counts: {} as Counts,
    engineCpuMs: null,
    engineGpuMs: null,
    sample: null,
    counters: {},
  }
}

/** Each pass's row as the report reads it: booked mean, own span mean, shared mean, the passes
 *  it met, and how the booked time misreads it. */
function rows(frames: FrameRecord[]) {
  const near = (value: number) => Math.round(value * 1e6) / 1e6
  return Object.fromEntries(
    benchPasses(frames).map((pass) => [
      pass.name,
      {
        booked: near(pass.mean),
        span: near(pass.spanMeanMs),
        shared: near(pass.sharedMs),
        overlaps: pass.overlaps.map(({ name, ms }) => [name, near(ms)]),
        misread: misreadOf(pass),
      },
    ]),
  )
}
const totals = (frames: FrameRecord[]) =>
  Object.fromEntries(
    Object.entries(passTotals(frames)!).map(([key, value]) => [key, Math.round(value * 1e6) / 1e6]),
  )

test('two overlapped passes: the shared stretch is booked to the one encoded first, each keeps its own span', () => {
  const frame = () =>
    frameOf([
      ['clear', 0, 2],
      ['projection', 1, 3],
    ])
  const frames = [frame(), frame()]
  assert.deepEqual(rows(frames), {
    clear: { booked: 2, span: 2, shared: 1, overlaps: [['projection', 1]], misread: 'shared' },
    projection: {
      booked: 1,
      span: 2,
      shared: 1,
      overlaps: [['clear', 1]],
      misread: 'span ≠ booked, shared',
    },
  })
  assert.deepEqual(totals(frames), {
    frameMs: 3,
    bookedMs: 3,
    unbookedMs: 0,
    spanMs: 4,
    overlapMs: 1,
  })
})

test('a pass inside another is booked nothing, its own span is its own, and what it shares counts once', () => {
  // `inner` lies inside `outer`; `side` overlaps both, so `inner` meets two passes on one stretch.
  const frames = [
    frameOf([
      ['outer', 0, 4],
      ['inner', 1, 2],
      ['side', 1.5, 3],
    ]),
  ]
  assert.deepEqual(rows(frames), {
    outer: {
      booked: 4,
      span: 4,
      shared: 2,
      overlaps: [
        ['side', 1.5],
        ['inner', 1],
      ],
      misread: 'shared',
    },
    inner: {
      booked: 0,
      span: 1,
      shared: 1,
      overlaps: [
        ['outer', 1],
        ['side', 0.5],
      ],
      misread: 'span ≠ booked, shared',
    },
    side: {
      booked: 0,
      span: 1.5,
      shared: 1.5,
      overlaps: [
        ['outer', 1.5],
        ['inner', 0.5],
      ],
      misread: 'span ≠ booked, shared',
    },
  })
  assert.deepEqual(totals(frames), {
    frameMs: 4,
    bookedMs: 4,
    unbookedMs: 0,
    spanMs: 6.5,
    overlapMs: 2.5,
  })
})

test('a pass with no overlap keeps its span booked and is not flagged; one run in an earlier idle is booked to none', () => {
  // `next` begins where `first` ends: they touch, they share nothing. `late` is encoded after
  // `far` but ran before it, in the idle between `next` and `far`.
  const frames = [
    frameOf([
      ['first', 0, 1],
      ['next', 1, 2],
      ['far', 5, 6],
      ['late', 3, 4],
    ]),
  ]
  const read = rows(frames)
  for (const name of ['first', 'next', 'far'])
    assert.deepEqual(read[name], { booked: 1, span: 1, shared: 0, overlaps: [], misread: '' })
  assert.deepEqual(read.late, {
    booked: 0,
    span: 1,
    shared: 0,
    overlaps: [],
    misread: 'span ≠ booked',
  })
  assert.deepEqual(totals(frames), {
    frameMs: 4,
    bookedMs: 3,
    unbookedMs: 1,
    spanMs: 4,
    overlapMs: 0,
  })
})

test('a row is misread past 20 % of its booked time, under the tables’ precision never', () => {
  const pass = (mean: number, spanMeanMs: number, sharedMs = 0) => ({ mean, spanMeanMs, sharedMs })
  assert.equal(misreadOf(pass(1, 1.1)), '')
  assert.equal(misreadOf(pass(1, 1.22)), 'span ≠ booked', 'past 20 % of the booked time')
  assert.equal(misreadOf(pass(0, 0.005, 0.005)), '', 'under 0.01 ms')
  assert.equal(misreadOf(pass(1, 1, 0.15)), '')
  assert.equal(misreadOf(pass(1, 1, 0.25)), 'shared')
})

test('the batches of one pass running beside one another are no other pass', () => {
  const frames = [
    frameOf([
      ['vsm.render.raster 3', 0, 2],
      ['vsm.render.raster 4', 1, 3],
    ]),
  ]
  const raster = rows(frames)['vsm.render.raster *']
  assert.deepEqual([raster.booked, raster.span, raster.overlaps], [3, 4, []])
})
