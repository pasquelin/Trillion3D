// The bench's timer read through its `close`, as a play reads it: a timestamp its slot already held
// at its window's last read is no time of this frame (`slotMemory.ts`, the engine's rule), nor is
// one at or below what its window read back before — the ring hands a window out every other
// frame, so a slot the frame did not write holds the stamps of the frame before last. Each window's
// first frame reads every stamp. A frame where a pass that encoded direct work wrote one timestamp
// of its two is not whole, named by that pass. A pass the engine timed is read from the engine's
// own query set, by the same rules; a frame holding one whose pair the bench cannot read is not
// whole. A frame of more passes than one query set holds is timed whole on more sets.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { SET_SLOTS, ns, timed } from './passTimer.fixture.ts'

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

test('a frame of more passes than a query set has timestamps for is timed whole, on one more set its window keeps', async () => {
  const { made, frame } = timed()
  const passes = SET_SLOTS / 2 + 1 // one pass past a query set's 4096 timestamps, two a pass
  const stamps = Array.from({ length: 2 * passes }, (_, k) => 100 + k)
  const full = await frame(Array<number>(passes).fill(1), ...stamps)
  assert.deepEqual(
    [full.passes.length, full.passes.at(-1)!.state, full.unionMs, full.notWhole],
    [passes, 'ok', passes, null],
    'every pass timed, the last on its window’s second set: the union whole',
  )
  const sets = made.querySets.length
  await frame([1], 10_000, 10_001)
  const again = await frame(Array<number>(passes).fill(1), ...stamps.map((ms) => 20_000 + ms))
  assert.deepEqual(
    [again.passes.at(-1)!.state, again.unionMs, again.notWhole, made.querySets.length],
    ['ok', passes, null, sets],
    'the window’s second set taken again, none made',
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

test("a pass the engine timed is read from the engine's own timestamps: its frame whole, beside the bench's passes", async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 64 })
  const writes = { querySet: engine, beginningOfPassWriteIndex: 34, endOfPassWriteIndex: 35 }
  /** A frame of the engine's pass then one of the bench's, each with a call: `engineMs` laid in
   *  the engine's set at its pair (none: the GPU wrote nothing there), `benchMs` in the window's. */
  const frame = async (engineMs: number[] | null, benchMs: number[]) => {
    const window = timer.open(device)
    const own = { label: 'reflection scene', timestampWrites: writes }
    assert.equal(timer.wrap('compute', own, 'frame'), own, "the engine's descriptor as it gave it")
    for (const label of ['reflection scene', 'bench']) {
      if (label === 'bench') timer.wrap('compute', { label }, 'frame')
      const pass = {}
      timer.watch(pass, true)
      timer.recordOf(pass)!.calls = 1
    }
    if (engineMs) stamp(engine, 34, engineMs.map(ns))
    stamp(window.sets[0]!, 2, benchMs.map(ns))
    const read = (await timer.close())!
    return [read.notWhole, read.unionMs, read.passes.map(({ label, state }) => [label, state])]
  }
  assert.deepEqual(
    await frame([100, 130], [130, 132]),
    [
      null,
      32,
      [
        ['reflection scene', 'ok'],
        ['bench', 'ok'],
      ],
    ],
    'the frame whole, the engine’s pass in its union',
  )
  assert.deepEqual(
    await frame(null, [150, 152]),
    [
      null,
      2,
      [
        ['reflection scene', 'lost'],
        ['bench', 'ok'],
      ],
    ],
    'a pair the engine’s set held at the last read is no time of this frame: a lost timer',
  )
  assert.deepEqual((await frame([200, 240], [240, 241]))[1], 41, 'written again, read again')
})
