// A site play's numbers (`numbers.ts`): a path read over the drawn images of its span alone, the
// panel's rule for what limited the frame, the fields beyond the figures summarised by path, and
// the passes of a path compared, a spread of the interval past 5 % flagged for a replay.
import test from 'node:test'
import assert from 'node:assert/strict'
import { acrossPasses, pathNumbers, type KeptWindow, type PathNumbers } from './numbers.ts'

/** An image of a time window, drawn in 25 ms (three refreshes of 120 Hz), its GPU at 20 ms and
 *  its CPU at 2 ms, unless `fields` say otherwise. */
const image = (n: number, atMs: number, fields: Record<string, unknown> = {}) => ({
  ...{ frame: n, image: n, atMs, verdict: 'drawn', intervalMs: 25, cpuMs: 2, gpuMs: 20 },
  ...{ outsideMs: null, refreshes: 3, bound: 'gpu', waitMs: 5, toNextRefreshMs: 3.3 },
  ...fields,
})

/** A time window as the panel keeps it, holding `images`, every field the play reads by name
 *  there, and `extra`. */
const timeWindow = (images: object[], extra: Record<string, unknown> = {}) =>
  ({
    ...{ frames: null, quantumNs: 100_000, cpuClockMs: 0.005, refreshMs: 25 / 3, images },
    frame: {
      ...{ intervalMs: null, waitMs: null, rate: null, cpuMs: null, held: 0, shares: [] },
      ...{ rateAtNextRefresh: null, stutters: null, refreshes: 3, bound: 'gpu' },
      toNextRefreshMs: null,
    },
    cpu: {},
    gpu: {
      ...{ frame: null, outside: null, idleAtMost: null, stages: {}, views: {} },
      ...{ sampledFrames: 1, droppedSamples: 0 },
    },
    options: { every: 1 },
    ...extra,
  }) as unknown as KeptWindow

const SPAN = { fromAtMs: 1000, toAtMs: 2000 }

/** Ten images drawn from 1000 ms, eight of 25 ms, one of 33 and one of 50; one held still between;
 *  one before the span, one at its end, and one read twice. */
function pathWindows() {
  const drawn = Array.from({ length: 10 }, (_, k) =>
    image(2 + k, 1000 + 25 * k, { intervalMs: [25, 25, 25, 25, 25, 25, 25, 25, 33, 50][k] }),
  )
  const before = image(1, 990, { intervalMs: 100 })
  const held = image(13, 1300, { verdict: 'still', intervalMs: 999, gpuMs: null })
  const atEnd = image(12, 2000, { intervalMs: 75 })
  const first = timeWindow([before, ...drawn.slice(0, 6)])
  return [first, timeWindow([drawn[5], ...drawn.slice(6), held, atEnd])]
}

test('a path reads the drawn images of its span, each once, a held one in its kinds only', () => {
  const numbers = pathNumbers(pathWindows(), SPAN)
  assert.equal(numbers.images, 11, 'ten drawn and one held, none before the span nor at its end')
  assert.deepEqual(numbers.kinds, { drawn: 10, still: 1 })
  const interval = numbers.intervalMs!
  assert.deepEqual([interval.n, interval.p50, interval.p95, interval.max], [10, 25, 50, 50])
  assert.ok(Math.abs(numbers.rate! - 1000 / 28.3) < 1e-9, 'images a second: 1000 over the mean')
  assert.deepEqual([numbers.gpuMs!.n, numbers.gpuMs!.p50, numbers.gpuMs!.p95], [10, 20, 20])
  assert.deepEqual([numbers.cpuMs!.n, numbers.cpuMs!.p50], [11, 2], 'the CPU apart, never added')
})

test("a path's refreshes and wait are the panel's rule over the whole path", () => {
  const numbers = pathNumbers(pathWindows(), SPAN)
  // A median of 25 ms is three refreshes of 8.33; a GPU mean of 20 passes the two before.
  assert.equal(numbers.refreshes, 3)
  assert.ok(Math.abs(numbers.toNextRefreshMs! - (20 - 50 / 3)) < 1e-9)
  assert.ok(Math.abs(numbers.waitMs! - (28.3 - 20)) < 1e-9, 'the mean interval less the GPU')
})

test('what limited the frame is what the panel said of most of the windows of the path', () => {
  assert.deepEqual(pathNumbers(pathWindows(), SPAN).bounds, { gpu: 2 })
  const said = (bound: string | null, atMs: number) =>
    timeWindow([image(atMs, atMs)], { frame: { ...timeWindow([]).frame, bound } })
  const windows = [said('gpu', 1000), said('pace', 1300), said(null, 1600), said('pace', 1900)]
  const numbers = pathNumbers([...windows, said('cpu', 2500)], SPAN)
  assert.equal(numbers.bound, 'pace')
  assert.deepEqual(numbers.bounds, { pace: 2, gpu: 1, none: 1 }, 'a window out of the span unread')
})

test('a path read with nothing drawn in its span measures nothing, never 0', () => {
  const numbers = pathNumbers(pathWindows(), { fromAtMs: 5000, toAtMs: 6000 })
  assert.equal(numbers.images, 0)
  assert.equal(numbers.intervalMs, null)
  assert.equal(numbers.rate, null)
  assert.equal(numbers.gpuMs, null)
})

test('the fields beyond the figures are summarised by their path, the known ones left out', () => {
  const paced = [
    image(1, 1000, { pace: { spacing: 2, cause: 'device' } }),
    image(2, 1025, { pace: { spacing: 3, cause: 'device' } }),
    image(3, 1050, { pace: { spacing: 3, cause: 'pace' } }),
  ]
  const skips = [
    { cause: 'waitsForDevice', n: 4 },
    { cause: 'paced', n: 2 },
  ]
  const frame = { ...timeWindow([]).frame, pace: { delay: 3 } }
  const windows = [timeWindow(paced, { skips, frame })]
  const { beyond } = pathNumbers(windows, SPAN)
  assert.deepEqual(Object.keys(beyond.images.numbers), ['pace.spacing'], 'no field read by name')
  const spacing = { n: 3, sum: 8, mean: 8 / 3, p50: 3, p95: 3, max: 3 }
  assert.deepEqual(beyond.images.numbers['pace.spacing'], spacing)
  assert.deepEqual(beyond.images.words, { 'pace.cause': { device: 2, pace: 1 } })
  assert.deepEqual(Object.keys(beyond.windows.numbers).sort(), ['frame.pace.delay', 'skips[].n'])
  assert.equal(beyond.windows.numbers['skips[].n'].sum, 6, "an array's items pooled, added")
  assert.deepEqual(beyond.windows.words, { 'skips[].cause': { waitsForDevice: 1, paced: 1 } })
  const plain = pathNumbers(pathWindows(), SPAN).beyond
  const none = { numbers: {}, words: {} }
  assert.deepEqual(plain, { images: none, windows: none })
})

/** A pass's numbers holding the figures compared: the interval's median `p50`, the others fixed. */
const pass = (p50: number) =>
  ({
    intervalMs: { p50, p95: 33, max: 50 },
    rate: 40,
    gpuMs: { p50: 15, p95: 18 },
    cpuMs: { p50: 2, p95: 3 },
  }) as unknown as PathNumbers

test('passes are compared by their median and their spread, the lowest to the highest', () => {
  const across = acrossPasses([pass(25), pass(25.5), pass(26)])
  const interval = across.figures.intervalP50!
  assert.deepEqual([interval.median, interval.min, interval.max], [25.5, 25, 26])
  assert.ok(Math.abs(interval.spread! - 1 / 25.5) < 1e-12, 'over the median')
  assert.equal(across.figures.gpuP50!.spread, 0)
  assert.deepEqual(across.replay, [], 'under 5 %: one reading')
})

test('a spread of the interval past 5 % flags the path for a replay, 5 % itself does not', () => {
  assert.deepEqual(acrossPasses([pass(24), pass(25), pass(26.5)]).replay, ['intervalP50'])
  assert.deepEqual(acrossPasses([pass(20), pass(20), pass(21)]).replay, [], '5 % exactly')
})

test('one pass read has no spread; a pass that did not reach the path is left out', () => {
  const one = acrossPasses([pass(25), null])
  assert.equal(one.passes, 1)
  assert.equal(one.figures.intervalP50!.spread, null)
  assert.deepEqual(one.replay, [])
})
