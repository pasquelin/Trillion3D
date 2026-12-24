// The bench's timer reading passes the engine timed (`passTimer.test.ts`, `passTimer.fixture.ts`).
import { readWords } from '../../../tests/kit/device/computeReadback.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSlotMemory } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import { stamp } from '../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { SET_SLOTS, lay, ns, timed, timedDevice } from './passTimer.fixture.ts'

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
  const read = new BigInt64Array((await readWords(device, readback, 128)).buffer)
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
    return [...new BigInt64Array((await readWords(device, readback, 16)).buffer)]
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
  // The first window again, last read at 100 and 130: the driver skipped the engine's pass, its slots still
  // hold the full frame's 200 and 230.
  const skipped = await frame(0, null)
  assert.deepEqual(
    [skipped.passes.map(({ state }) => state), skipped.unionMs],
    [['lost'], 0],
    "the full frame's pair, never this image's 30 ms",
  )
})

test('a slot the engine’s pass took between two of the bench’s keeps the first one’s stamps: the second skipped is a lost timer', async () => {
  const { device, timer } = timed()
  const engine = device.createQuerySet({ type: 'timestamp', count: 8 })
  const own = {
    label: 'engine',
    timestampWrites: { querySet: engine, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 },
  }
  /** A frame of one pass, the bench's (`own` absent) or the engine's, stamped at `at` or skipped. */
  const frame = async (descriptor: object, at?: number[]) => {
    const window = timer.open(device)
    timer.wrap('compute', descriptor, 'frame')
    const pass = {}
    timer.watch(pass, true)
    timer.recordOf(pass)!.calls = 1
    if (at && descriptor === own) stamp(engine, 0, at.map(ns))
    else if (at) lay(window, at.map(ns))
    const { passes, unionMs } = (await timer.close())!
    return [passes[0]!.state, unionMs]
  }
  const other = () => frame({ label: 'other window' }, [1, 2])
  assert.deepEqual(await frame({ label: 'bench' }, [10, 13]), ['ok', 3])
  await other()
  assert.deepEqual(await frame(own, [100, 130]), ['ok', 30])
  await other()
  assert.deepEqual(await frame({ label: 'bench' }), ['lost', 0], 'the 3 ms of four frames back')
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

/** A device whose two windows each read their first frame, one pass stamped in each: every stamp the GPU wrote is the frame's. */
async function bothWindowsRead() {
  const frame = timedDevice()
  assert.deepEqual(await frame([['shadow', [2000, 2003]]]), [3, [['shadow', 'ok', null]]])
  assert.deepEqual(await frame([['shadow', [2020, 2024]]]), [4, [['shadow', 'ok', null]]])
  return frame
}

test('a slot the frame before last stamped and this frame did not is a lost timer, out of the union', async () => {
  const frame = await bothWindowsRead()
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

test('a frame the GPU stamped nothing of, or that timed nothing, keeps what its window’s slots held', async () => {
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

// A device's clock need not rise from one submission to the next: Dawn's timestamps on a Metal GPU
// came back below what the same window read two frames before, and every such pass was read lost,
// its 0 ms the dissect proof's fastest round (`tests/gpu/bench/dissect.gpu.ts`). A stamp is a
// frame's when its slot no longer holds what the window read there, as the engine's rule says
// (`slotMemory.ts`): its value is compared, never placed on the clock.
test('a window whose clock reads below what it read before still reads the stamps its frame wrote', async () => {
  const frame = await bothWindowsRead()
  // The first window again, the clock 500 ms back.
  assert.deepEqual(await frame([['shadow', [1500, 1505]]]), [5, [['shadow', 'ok', null]]])
  // Its slot left as that frame wrote it, under a clock back again: still the stale stamp.
  await frame([['shadow', [1520, 1521]]])
  assert.deepEqual(await frame([['shadow', null]]), [0, [['shadow', 'lost', 'no-stamp']]])
})
