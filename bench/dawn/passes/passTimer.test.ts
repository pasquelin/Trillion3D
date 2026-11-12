// The bench's timer read through its `close`, as a play reads it: a timestamp its slot already held
// at its window's last read is no time of this frame (`slotMemory.ts`, the engine's rule), nor is
// one at or below what its window read back before — the ring hands a window out every other
// frame, so a slot the frame did not write holds the stamps of the frame before last. Each window's
// first frame reads every stamp. A frame where a pass that encoded direct work wrote one timestamp
// of its two is not whole, named by that pass; one holding a pass the engine timed is not whole
// either.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeDevice } from '../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { installGpuGlobals } from '../../../tests/kit/fakeDevice/globals.ts'
import type { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createPassTimer } from './passTimer.ts'

installGpuGlobals()
const ns = (ms: number) => BigInt(Math.round(ms * 1e6))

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

/** A timer on a device whose GPU writes what each frame says: `frame` times passes, each with a
 *  call, stamped `[begin, end]` ms, or `null` where the GPU wrote nothing — its slot keeps what it
 *  held, zero at first. */
function timedDevice() {
  /** Each window's slots, by its resolved buffer, as the GPU left them. */
  const slots = new Map<unknown, bigint[]>()
  const device = {
    createQuerySet: () => ({}),
    createBuffer: () => ({}),
    createCommandEncoder: () => ({ resolveQuerySet() {}, finish: () => ({}) }),
    queue: { submit() {} },
  } as unknown as GPUDevice
  const read = (async (_on: GPUDevice, from: GPUBuffer, bytes: number) =>
    new Uint32Array(
      BigInt64Array.from(slots.get(from)!.slice(0, bytes / 8)).buffer,
    )) as typeof readGpuBuffer
  const timer = createPassTimer((work) => work(), read)
  const frame = async (passes: [label: string, stamps: [number, number] | null][]) => {
    const window = timer.open(device)
    const held = slots.get(window.resolved) ?? []
    slots.set(window.resolved, held)
    passes.forEach(([label, stamps], k) => {
      const pass = {}
      timer.wrap('compute', { label }, '')
      timer.watch(pass, true)
      timer.recordOf(pass)!.calls = 1
      held[2 * k] = stamps ? ns(stamps[0]) : (held[2 * k] ?? 0n)
      held[2 * k + 1] = stamps ? ns(stamps[1]) : (held[2 * k + 1] ?? 0n)
    })
    const gpu = (await timer.close())!
    return [gpu.unionMs, gpu.passes.map(({ label, state, dropped }) => [label, state, dropped])]
  }
  return frame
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

test('a slot the frame before last stamped and this frame did not is a lost timer, out of the union', async () => {
  const frame = timedDevice()
  // Each window's first frame: every stamp the GPU wrote is the frame's.
  assert.deepEqual(await frame([['shadow', [2000, 2003]]]), [3, [['shadow', 'ok', null]]])
  assert.deepEqual(await frame([['shadow', [2020, 2024]]]), [4, [['shadow', 'ok', null]]])
  // The first window again: the blur's slot still holds the shadow's stamps of two frames back.
  assert.deepEqual(
    await frame([
      ['blur', null],
      ['shadow', [2040, 2045]],
    ]),
    [
      5,
      [
        ['blur', 'lost', 'no-stamp'],
        ['shadow', 'ok', null],
      ],
    ],
  )
})

test('a frame the GPU stamped nothing of, or that timed nothing, keeps its window’s floor', async () => {
  const frame = timedDevice()
  await frame([
    ['shadow', [2000, 2003]],
    ['blur', [2005, 2010]],
  ])
  await frame([])
  // Its one slot holds the shadow's stamps of two frames back, below what the window read then.
  assert.deepEqual(await frame([['shadow', null]]), [0, [['shadow', 'lost', 'no-stamp']]])
  await frame([])
  // The blur's slot was not read since the first frame: still none of this one's.
  assert.deepEqual(
    await frame([
      ['shadow', [2100, 2104]],
      ['blur', null],
    ]),
    [
      4,
      [
        ['shadow', 'ok', null],
        ['blur', 'lost', 'no-stamp'],
      ],
    ],
  )
})
