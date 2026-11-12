// The bench's timer read through its `close`, as a play reads it: a timestamp its slot already held
// at its window's last read is no time of this frame (`slotMemory.ts`, the engine's rule), and a
// frame where a pass that encoded direct work wrote one timestamp of its two is not whole, named by
// that pass; one holding a pass the engine timed is not whole either.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { createPassTimer } from './passTimer.ts'

/** A timer on the kit's device with timestamp queries. `frame(work, ...ms)` opens the next window
 *  of the ring (two, taken in turn), wraps a compute pass for each of `work` — the direct
 *  dispatches encoded in it, or `'indirect'` one indirect dispatch alone —, lays `ms` (the device's
 *  clock) in the window's query set from its first slot, the rest holding what they held, and
 *  closes it: the timer's own resolve and copy carry them (`stamp`). */
function timed() {
  const { device } = fakeDevice({ features: ['timestamp-query'] })
  const timer = createPassTimer((work) => work())
  const frame = async (work: readonly (number | 'indirect')[], ...ms: number[]) => {
    const window = timer.open(device)
    work.forEach((encoded, k) => {
      const pass = {}
      timer.wrap('compute', { label: `p${k}` }, 'frame')
      timer.watch(pass, true)
      const record = timer.recordOf(pass)!
      if (encoded === 'indirect') record.indirect = 1
      else record.calls = encoded
    })
    stamp(
      window.set,
      0,
      ms.map((at) => BigInt(at) * 1_000_000n),
    )
    return (await timer.close())!
  }
  return { device, timer, frame }
}

test("a pass the driver skipped keeps its window's last pair: no time of this frame, the window freed", async () => {
  const { timer, frame } = timed()
  const first = await frame([1, 1], 100, 104, 105, 110)
  assert.deepEqual([first.unionMs, first.windowMs, first.notWhole], [9, 10, null])
  await frame([1, 1], 150, 152, 153, 155)
  // The first window again: the second pass skipped, its slots still hold the first frame's pair.
  const later = await frame([1, 1], 200, 203)
  assert.deepEqual(
    [later.unionMs, later.windowMs, later.passes.map((pass) => pass.state), later.notWhole],
    [3, 3, ['ok', 'lost'], null],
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

test('a pass that encoded work and wrote one timestamp of its two voids its frame alone, named; one that encoded nothing voids none', async () => {
  const { frame } = timed()
  await frame([1, 1], 100, 104, 105, 110)
  await frame([1, 1], 150, 152, 153, 155)
  // The first window again: the second pass's beginning left behind, its end new.
  const half = await frame([1, 1], 200, 203, 105, 210)
  assert.deepEqual(
    [half.passes.map((pass) => pass.state), half.unionMs, half.notWhole],
    [['ok', 'lost'], 3, { cause: 'half', pass: 'p1' }],
    'its time unknown, never read: the frame is not whole, by that pass',
  )
  const next = await frame([1, 1], 250, 252, 253, 255)
  assert.equal(next.notWhole, null, 'the next frame read whole again')
  // The first window once more, the second pass encoding nothing: its beginning left behind again.
  const empty = await frame([1, 0], 300, 303, 105, 310)
  assert.deepEqual(
    [empty.passes.map((pass) => pass.state), empty.unionMs, empty.notWhole],
    [['ok', 'empty'], 3, null],
    'a pass that encoded nothing reads zero and leaves its frame whole',
  )
})

test('a pass of indirect work alone that wrote one timestamp of its two reads unknown and leaves its frame whole', async () => {
  const { frame } = timed()
  await frame([1, 1], 100, 104, 105, 110)
  await frame([1, 1], 150, 152, 153, 155)
  // The first window again: the indirect pass's beginning left behind, its end new.
  const half = await frame([1, 'indirect'], 200, 203, 105, 210)
  assert.deepEqual(
    [half.passes.map((pass) => pass.state), half.unionMs, half.notWhole],
    [['ok', 'unknown'], 3, null],
    'it may have run nothing, as an empty pass every frame: doubted, never a frame voided',
  )
})

test('a frame holding a pass the engine timed is not whole, whatever the bench timed beside it', async () => {
  const { device, timer } = timed()
  const own = { label: 'engine', timestampWrites: {} as GPUComputePassTimestampWrites }
  for (const beside of [0, 1]) {
    timer.open(device)
    timer.wrap('compute', own, 'frame')
    if (beside) timer.wrap('compute', { label: 'bench' }, 'frame')
    const read = (await timer.close())!
    assert.deepEqual(read.notWhole, { cause: 'engine' }, `${beside} pass of the bench beside it`)
  }
})
