// The bench's timer read through its `close`, as a play reads it: a timestamp its slot already held
// at its window's last read is no time of this frame (`slotMemory.ts`, the engine's rule), and a
// frame where a pass that encoded work wrote one timestamp of its two is not whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeBuffer } from '../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createPassTimer } from './passTimer.ts'

/** A timer on the kit's device with timestamp queries. `frame(work, ...ms)` opens the next window
 *  of the ring (two, taken in turn), wraps two compute passes — `work[k]` dispatches encoded in the
 *  `k`th —, lays `ms` (the device's clock) in the window's slots from the first, the rest holding
 *  what they held, and closes it. */
function timed() {
  const { device } = fakeDevice({ features: ['timestamp-query'] })
  const timer = createPassTimer((work) => work())
  const frame = async (work: [number, number], ...ms: number[]) => {
    const window = timer.open(device)
    work.forEach((calls, k) => {
      const pass = {}
      timer.wrap('compute', { label: `p${k}` }, 'frame')
      timer.watch(pass, true)
      timer.recordOf(pass)!.calls = calls
    })
    const slots = new BigInt64Array((window.resolved as unknown as FakeBuffer).data.buffer)
    slots.set(ms.map((at) => BigInt(at) * 1_000_000n))
    return (await timer.close())!
  }
  return { timer, frame }
}

test("a pass the driver skipped keeps its window's last pair: no time of this frame, the window freed", async () => {
  const { timer, frame } = timed()
  const first = await frame([1, 1], 100, 104, 105, 110)
  assert.deepEqual([first.unionMs, first.windowMs, first.complete], [9, 10, true])
  await frame([1, 1], 150, 152, 153, 155)
  // The first window again: the second pass skipped, its slots still hold the first frame's pair.
  const later = await frame([1, 1], 200, 203)
  assert.deepEqual(
    [later.unionMs, later.windowMs, later.passes.map((pass) => pass.state), later.complete],
    [3, 3, ['ok', 'lost'], true],
    'the frame is the first pass alone; the second, its work encoded and no timestamp, a lost timer',
  )
  assert.equal(timer.size(), 0, 'closed: no window open')
  const descriptor = { label: 'after' }
  assert.equal(
    timer.wrap('compute', descriptor, 'frame'),
    descriptor,
    'a pass begun after the close carries no timestamp of the window it freed',
  )
})

test('a pass that encoded work and wrote one timestamp of its two voids its frame alone; one that encoded nothing voids none', async () => {
  const { frame } = timed()
  await frame([1, 1], 100, 104, 105, 110)
  await frame([1, 1], 150, 152, 153, 155)
  // The first window again: the second pass's beginning left behind, its end new.
  const half = await frame([1, 1], 200, 203, 105, 210)
  assert.deepEqual(
    [half.passes.map((pass) => pass.state), half.unionMs, half.complete],
    [['ok', 'lost'], 3, false],
    'its time unknown, never read: the frame is not whole',
  )
  const next = await frame([1, 1], 250, 252, 253, 255)
  assert.equal(next.complete, true, 'the next frame read whole again')
  // The first window once more, the second pass encoding nothing: its beginning left behind again.
  const empty = await frame([1, 0], 300, 303, 105, 310)
  assert.deepEqual(
    [empty.passes.map((pass) => pass.state), empty.unionMs, empty.complete],
    [['ok', 'empty'], 3, true],
    'a pass that encoded nothing reads zero and leaves its frame whole',
  )
})
