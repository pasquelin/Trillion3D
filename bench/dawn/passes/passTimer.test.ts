// The bench's timer reads a pass the driver skipped as one that wrote nothing: its slots still hold
// what the window's last frame wrote there, no time of this frame (`slotMemory.ts`, the engine's
// rule), never a span from frames ago that would stretch the frame's window and its GPU time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSlotMemory } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import { emptyWork } from './passWorkHooks.ts'
import { readPasses } from './passSpans.ts'
import { unwrittenAsZero } from './passTimer.ts'

/** Timestamps as a window resolved them, ms on the device's clock. */
const stamps = (...ms: number[]) => BigInt64Array.from(ms, (at) => BigInt(at) * 1_000_000n)

/** Two compute passes, `a` then `b`, each a dispatch encoded. */
const PASSES = ['a', 'b'].map((label, k) => ({
  label,
  kind: 'compute' as const,
  at: 2 * k,
  ...emptyWork(),
  calls: 1,
}))

test("a pass the driver skipped keeps an older frame's pair in its slots: no time of this frame", () => {
  const memory = createSlotMemory(4)
  const fresh = unwrittenAsZero(stamps(100, 104, 105, 110), memory.read(1))
  const first = readPasses(fresh, PASSES, true)
  assert.deepEqual([first.unionMs, first.windowMs], [9, 10])
  // Two frames on, the same window: pass b skipped, its slots still hold the first frame's pair.
  const later = unwrittenAsZero(stamps(200, 203, 105, 110), memory.read(3))
  const read = readPasses(later, PASSES, true)
  assert.deepEqual(
    [read.unionMs, read.windowMs, read.passes.map((pass) => pass.state)],
    [3, 3, ['ok', 'lost']],
    'the frame is pass a alone; b, its work encoded and no timestamp, a lost timer',
  )
})
