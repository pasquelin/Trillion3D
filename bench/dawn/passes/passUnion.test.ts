// The frame's GPU time is the union of the passes that encoded work and stand in the frame's
// window: a pass that encoded nothing keeps the stamps an earlier frame left in its slot, and one
// whose stamps lie far from the frame's is no part of it; each is dropped and says why.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPasses, WINDOW_MS } from './passSpans.ts'
import { emptyWork, type PassWork } from './passWorkHooks.ts'

const ns = (ms: number) => BigInt(Math.round(ms * 1e6))
/** The passes of a frame: each `[label, work, begin ms, end ms]`, stamps two a pass. */
function frame(passes: [string, Partial<PassWork>, number, number][]) {
  const stamps = passes.flatMap(([, , begin, end]) => [ns(begin), ns(end)])
  return readPasses(
    stamps,
    passes.map(([label, work], k) => ({
      label,
      kind: 'compute' as const,
      at: 2 * k,
      ...emptyWork(),
      ...work,
    })),
    true,
  )
}

/** A frame at 2000 ms whose real passes run back to back, 15 ms in all. */
const REAL: [string, Partial<PassWork>, number, number][] = [
  ['a', { calls: 1 }, 2000, 2008],
  ['b', { calls: 2 }, 2007, 2012],
  ['c', { indirect: 1 }, 2012, 2015],
]

test('a pass that encoded nothing, with the stamps of an earlier frame, is not in the union', () => {
  const base = frame(REAL)
  // The stale slot: 1.02 s before the frame, 5.6 ms long.
  const stale = frame([REAL[0], ['motion blur', {}, 980, 985.6], REAL[1], REAL[2]])
  assert.equal(base.unionMs, 15)
  assert.equal(stale.unionMs, base.unionMs)
  assert.equal(stale.windowMs, base.windowMs)
  assert.deepEqual(
    stale.passes
      .filter((pass) => pass.dropped)
      .map(({ label, dropped, ms }) => [label, dropped, ms]),
    [['motion blur', 'no-work', 0]],
  )
  assert.equal(stale.passes.filter((pass) => !pass.dropped).length, 3)
})

test('a pass that encoded work but whose stamps lie outside the frame is dropped and listed', () => {
  const far = frame([
    REAL[0],
    ['late slot', { calls: 1 }, 2000 + 2 * WINDOW_MS, 2000 + 2 * WINDOW_MS + 4],
    REAL[1],
    REAL[2],
  ])
  assert.equal(far.unionMs, 15)
  assert.deepEqual(
    far.passes.filter((pass) => pass.dropped).map(({ label, dropped }) => [label, dropped]),
    [['late slot', 'outside-window']],
  )
})

test('the frame’s window is set by the passes that encoded work, however many stale slots it holds', () => {
  const stale = (k: number): [string, Partial<PassWork>, number, number] => [
    `stale ${k}`,
    {},
    980 + k,
    981 + k,
  ]
  const read = frame([stale(0), stale(1), stale(2), REAL[0], REAL[1]])
  assert.equal(read.unionMs, 12)
  assert.deepEqual(
    read.passes.map((pass) => pass.dropped),
    ['no-work', 'no-work', 'no-work', null, null],
  )
})

test('passes that overlap stay a union, not a sum, and nothing is dropped from a coherent frame', () => {
  const read = frame(REAL)
  assert.equal(
    read.passes.some((pass) => pass.dropped),
    false,
  )
  assert.equal(
    read.passes.reduce((sum, pass) => sum + pass.ms, 0),
    read.unionMs,
  )
  assert.ok(read.passes.reduce((sum, pass) => sum + pass.spanMs, 0) > read.unionMs)
})

test('a render pass that only clears its attachment encoded work and stays', () => {
  const read = frame([REAL[0], ['clear', { attachBytes: 4096 }, 2008, 2009], REAL[2]])
  assert.equal(
    read.passes.some((pass) => pass.dropped),
    false,
  )
  assert.equal(read.unionMs, 9 + 3)
})
