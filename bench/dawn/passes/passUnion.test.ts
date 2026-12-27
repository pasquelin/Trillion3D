// The frame's GPU time is the union of the passes stamped in the frame: a slot the frame did not
// write keeps an earlier frame's stamp, two frames back as the timer's ring turns, which the timer
// reads as none (`unwrittenAsZero`, a zero here) however near. A pass left out says why: it encoded
// nothing, a real zero, or it encoded work and its timer was lost.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FrameRecord } from '../capture/frames.ts'
import { timerDoubts } from '../report/trust.ts'
import { benchPasses, timerStates } from './benchPasses.ts'
import { readPasses } from './passSpans.ts'
import { emptyWork } from './passWorkHooks.ts'
import type { PassWork } from '../capture/frameGpu.ts'

const ns = (ms: number) => BigInt(Math.round(ms * 1e6))
/** The passes of a frame: each `[label, work, begin ms, end ms]`, stamps two a pass, a stamp at or
 *  below `stale` ms an earlier frame's, which the timer reads as none: zero (`unwrittenAsZero`). */
function frame(passes: [string, Partial<PassWork>, number, number][], stale = 0) {
  const stampOf = (ms: number) => (ms <= stale ? 0n : ns(ms))
  const stamps = passes.flatMap(([, , begin, end]) => [stampOf(begin), stampOf(end)])
  return readPasses(
    stamps,
    passes.map(([label, work], k) => ({
      label,
      kind: 'compute' as const,
      at: 2 * k,
      ...emptyWork(),
      ...work,
    })),
    null,
  )
}

/** A frame at 2000 ms whose real passes run back to back, 15 ms in all. */
const REAL: [string, Partial<PassWork>, number, number][] = [
  ['a', { calls: 1 }, 2000, 2008],
  ['b', { calls: 2 }, 2007, 2012],
  ['c', { indirect: 1 }, 2012, 2015],
]
/** The last stamp the window read back, two frames before this one: those of its slots the frame did
 *  not write. */
const FLOOR = 1970

test('a pass that encoded nothing, with the stamps of an earlier frame, is not in the union', () => {
  const base = frame(REAL, FLOOR)
  // The stale slot: 1.02 s before the frame, 5.6 ms long.
  const stale = frame([REAL[0], ['motion blur', {}, 980, 985.6], REAL[1], REAL[2]], FLOOR)
  assert.equal(base.unionMs, 15)
  assert.equal(stale.unionMs, base.unionMs)
  assert.equal(stale.windowMs, base.windowMs)
  assert.deepEqual(
    stale.passes
      .filter((pass) => pass.dropped)
      .map(({ label, state, dropped, ms }) => [label, state, dropped, ms]),
    [['motion blur', 'empty', 'no-work', 0]],
  )
  assert.equal(stale.passes.filter((pass) => !pass.dropped).length, 3)
})

test('a pass that encoded work, its slot holding the frame before last’s stamps, is a lost timer and a doubt, out of the union', () => {
  // Two frames back, 33 ms before this one: as near as a ring of two windows reuses a slot.
  const read = frame([REAL[0], ['late slot', { calls: 1 }, 1967, 1970], REAL[1], REAL[2]], FLOOR)
  assert.equal(read.unionMs, 15)
  assert.deepEqual(
    read.passes
      .filter((pass) => pass.dropped)
      .map(({ label, state, dropped }) => [label, state, dropped]),
    [['late slot', 'lost', 'no-stamp']],
  )
  const timed = { drawn: true, gpu: read } as FrameRecord
  const doubts = timerDoubts({
    passes: benchPasses([timed]),
    timers: timerStates([timed]),
    numbers: {
      gpuMs: null,
      engineFrameGpuMs: null,
      drawn: 1,
      notWhole: { engine: 0, half: {} },
    },
  })
  assert.match(doubts.join('\n'), /timer lost: "late slot"/)
})

test('slots with no stamp of their frame are left out however many: a lost timer, a clear, indirect work, a real zero', () => {
  const read = frame(
    [
      REAL[0],
      ['lost', { calls: 1 }, 0, 0],
      ['lost too', { calls: 1 }, 0, 0],
      ['half stamped', { calls: 1 }, 1965, 2003],
      ['clear', { attachBytes: 4096 }, 0, 0],
      ['indirect', { indirect: 1 }, 1960, 1961],
      ['nothing', {}, 0, 0],
      REAL[1],
    ],
    FLOOR,
  )
  assert.equal(read.unionMs, 12)
  assert.deepEqual(
    read.passes.map(({ state, dropped }) => [state, dropped]),
    [
      ['ok', null],
      ['lost', 'no-stamp'],
      ['lost', 'no-stamp'],
      ['lost', 'no-stamp'],
      ['lost', 'no-stamp'],
      ['unknown', 'no-stamp'],
      ['empty', 'no-work'],
      ['ok', null],
    ],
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

test('a pass its frame stamped stays in the union, whatever the bench read of its work', () => {
  // A clear the bench sized, and one on a format it cannot size: no work read, the frame's stamps.
  for (const work of [{ attachBytes: 4096 }, {}]) {
    const read = frame([REAL[0], ['clear', work, 2008, 2009], REAL[2]], FLOOR)
    assert.equal(
      read.passes.some((pass) => pass.dropped),
      false,
    )
    assert.equal(read.unionMs, 9 + 3)
  }
})
