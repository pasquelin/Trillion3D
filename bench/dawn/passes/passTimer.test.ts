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
import { fakeDevice } from '../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { installGpuGlobals } from '../../../tests/kit/fakeDevice/globals.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createSlotMemory } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import { createPassTimer } from './passTimer.ts'

installGpuGlobals()
const ns = (ms: number) => BigInt(Math.round(ms * 1e6))

/** Timestamps of one query set (`passTimer.ts`). */
const SET_SLOTS = 4096

/** Lays `ns` in a window's slots from its first, each in its query set, the rest holding what they
 *  held (`stamp`). */
const lay = (window: { sets: GPUQuerySet[] }, ns: readonly bigint[]) => {
  for (let first = 0; first < ns.length; first += SET_SLOTS)
    stamp(window.sets[first / SET_SLOTS]!, 0, ns.slice(first, first + SET_SLOTS))
}

/** A timer on the kit's device with timestamp queries. `frame(work, ...ms)` opens the next window
 *  of the ring (two, taken in turn), wraps a compute pass for each of `work` — the direct
 *  dispatches encoded in it, or `'indirect'` one indirect dispatch alone —, lays `ms` (the device's
 *  clock) in the window's slots from its first, the rest holding what they held, and closes it: the
 *  timer's own resolve and copy carry them (`lay`). */
function timed() {
  const made = fakeDevice({ features: ['timestamp-query'] })
  const { device } = made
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
    lay(
      window,
      ms.map((at) => BigInt(at) * 1_000_000n),
    )
    return (await timer.close())!
  }
  return { device, made, timer, frame }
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

test("a split pass the engine timed has the engine read its pieces' span, from the first's beginning to the last's end", async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 8 })
  stamp(engine, 0, [1n, 2n, 3n, 4n, 5n, 6n]) // what an earlier image left in the engine's slots
  const window = timer.open(device)
  // The engine's pair at 4 and 5, its pass split into two pieces the bench times at 0–1 and 2–3.
  const pieces = [{}, {}]
  for (const [k, piece] of pieces.entries()) {
    timer.wrap('compute', { label: `reflection scene · kernel ${k}` }, 'frame')
    timer.watch(piece, true)
  }
  timer.lend(
    { querySet: engine, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 },
    pieces[0]!,
    pieces[1]!,
  )
  lay(window, [10, 12, 12, 15].map(ns))
  // The engine's read: its slots 3 to 5 resolved at 0, then the pair copied out at 64.
  const resolve = device.createBuffer({
    size: 256,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  })
  const readback = device.createBuffer({
    size: 128,
    usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  const encoder = device.createCommandEncoder()
  encoder.resolveQuerySet(engine, 3, 3, resolve, 0)
  timer.heardResolve(engine, 3, 3, resolve, 0)
  encoder.copyBufferToBuffer(resolve, 8, readback, 64, 16)
  timer.heardCopy(encoder, resolve, 8, readback, 64, 16)
  device.queue.submit([encoder.finish()])
  const read = new BigInt64Array((await readGpuBuffer(device, readback, 128))!.buffer)
  assert.deepEqual([read[8], read[9]], [ns(10), ns(15)], 'the pieces’ span, over the stale pair')
  const gpu = (await timer.close())!
  assert.deepEqual(
    [gpu.notWhole, gpu.unionMs, gpu.passes.length],
    [null, 5, 2],
    'the pieces the bench’s own',
  )
})

test('a split pass that dispatched nothing has the engine read its pair unwritten; one whose pieces ran untimed, invalid; never what its slots held', async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 8 })
  stamp(engine, 0, [1n, 2n, 3n, 4n, 5n, 6n]) // what an earlier image left in the engine's slots
  /** The engine's read of its pair at 4 and 5: resolved, copied out, read back. */
  const engineRead = async () => {
    const resolve = device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    })
    const readback = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    })
    const encoder = device.createCommandEncoder()
    encoder.resolveQuerySet(engine, 4, 2, resolve, 0)
    timer.heardResolve(engine, 4, 2, resolve, 0)
    encoder.copyBufferToBuffer(resolve, 0, readback, 0, 16)
    timer.heardCopy(encoder, resolve, 0, readback, 0, 16)
    device.queue.submit([encoder.finish()])
    return [...new BigInt64Array((await readGpuBuffer(device, readback, 16))!.buffer)]
  }
  /** Which of its pair the engine reads as this image's, by its own rule (`sample.ts`): new to
   *  its slot (`slotMemory.ts`), and never zero. One alone is an invalid pair, neither a skip. */
  const memory = createSlotMemory(8)
  let image = 0
  const wrote = ([begin, end]: bigint[]) => {
    const stale = memory.read(++image)
    return [!stale(4, begin!) && begin !== 0n, !stale(5, end!) && end !== 0n]
  }
  const writes = { querySet: engine, beginningOfPassWriteIndex: 4, endOfPassWriteIndex: 5 }
  for (const time of ['once', 'again']) {
    timer.open(device)
    // Its pieces begun with no window open: neither carries the bench's timestamps.
    timer.lend(writes, {}, {})
    assert.deepEqual(
      wrote(await engineRead()),
      [true, false],
      `pieces untimed, ${time}: invalid, never a skipped pass's pair`,
    )
    await timer.close()
  }
  timer.open(device)
  // A pass that dispatched nothing: no piece at all.
  timer.lend(writes)
  assert.deepEqual(await engineRead(), [0n, 0n], 'no piece: zero, not the stale 5 and 6')
  await timer.close()
})

test("a pass the engine timed past a query set's room is read whole; skipped the image after, it is a lost timer", async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 8 })
  const own = {
    label: 'engine',
    timestampWrites: { querySet: engine, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 },
  }
  /** A frame of `bench` passes of the bench's then the engine's, each with a call; `engineMs`
   *  laid in the engine's set at its pair (none: the GPU skipped the pass). */
  const frame = async (bench: number, engineMs: number[] | null) => {
    const window = timer.open(device)
    for (let k = 0; k <= bench; k++) {
      timer.wrap('compute', k < bench ? { label: `p${k}` } : own, 'frame')
      const pass = {}
      timer.watch(pass, true)
      timer.recordOf(pass)!.calls = 1
    }
    if (engineMs) stamp(engine, 0, engineMs.map(ns))
    lay(
      window,
      Array.from({ length: 2 * bench }, (_, k) => ns(10 + k / 1000)),
    )
    return (await timer.close())!
  }
  await frame(0, [100, 130]) // the first window: the engine's pass read
  // The second: the engine's pass past its first set's room, on its second.
  const full = await frame(SET_SLOTS / 2, [200, 230])
  assert.deepEqual(
    [full.notWhole, full.passes.at(-1)!.state, full.passes.at(-1)!.spanMs],
    [null, 'ok', 30],
  )
  // The first window again, its floor 130: the driver skipped the engine's pass, its slots still
  // hold the full frame's 200 and 230.
  const skipped = await frame(0, null)
  assert.deepEqual(
    [skipped.passes.map(({ state }) => state), skipped.unionMs],
    [['lost'], 0],
    "the full frame's pair, never this image's 30 ms",
  )
})

test('a frame holding a pass the engine gave one timestamp of its two is not whole, whatever the bench timed beside it', async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 4 })
  const own = {
    label: 'engine',
    timestampWrites: { querySet: engine, beginningOfPassWriteIndex: 0 },
  }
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
