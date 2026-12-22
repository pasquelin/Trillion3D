// The slots of a running cut grown in place, on the kit's device: made beside, a piece at a time
// between the frames, whatever takes, leaves or arrives meanwhile; put in place at a frame's entry for
// the price of what was written since, whatever is resident; refused, the cut whole and not asked
// again at each image.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { seeded } from '../../session/world/loading/state.fixture.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { CLUSTER_INFO_BYTES } from './info/clusterInfoLayout.ts'
import { SLOT_CLUSTERS, slotsOf } from './pack/packSlots.ts'
import { seatsOf, seedOf, wholeDrawn } from './runtime/runtimeSeats.fixture.ts'
import type { DagRoot } from './types.ts'

type Run = Awaited<ReturnType<typeof seatsOf>>

/** Every step of a growth takes a task of its own: the clock moves on at each read. */
function slowly(t: TestContext) {
  let now = performance.now()
  t.mock.method(performance, 'now', () => (now += 2))
}

/** The next image asks the slots owed; `meanwhile` runs between each two steps of their making. The
 *  steps it ran between. */
async function made({ dispatch, selection }: Run, meanwhile = () => {}) {
  dispatch()
  let steps = 0,
    growing = true
  void selection.growing?.then(() => (growing = false))
  while (selection.growing && growing) {
    meanwhile()
    steps++
    await yieldToEventLoop()
  }
  await yieldToEventLoop()
  return steps
}

/** The words the device holds of the cluster records, and of their edges. */
const infoWords = ({ selection }: Run) => wordsOf(selection.info)
const edgeWords = ({ selection }: Run) => wordsOf(selection.edges)
const wordsOf = (buffer: GPUBuffer) => {
  const { data } = buffer as unknown as { data: Uint8Array }
  return new Uint32Array(data.buffer, data.byteOffset, data.length / 4)
}

/** Record `n` written `value` by the host, as the residency writes it (`../cluster/infoStage.ts`). */
function writeRecord({ selection, gpu }: Run, n: number, value: number) {
  const words = new Uint32Array(CLUSTER_INFO_BYTES / 4).fill(value)
  gpu.device.queue.writeBuffer(selection.info, n * CLUSTER_INFO_BYTES, words)
  selection.infoWritten?.(n, 1)
}

test('whatever moves while the slots are made, the cut draws on as the world packed whole', async (t) => {
  slowly(t)
  for (let from = 1, grown = 0; grown < 12; grown++) {
    const seed = seedOf(5, from)
    from = seed + 1
    const run = await seatsOf(seed, 2),
      { cells, seats, cut, flags } = run,
      next = seeded(seed),
      held = new Set<number>(),
      resident = flags.slice(),
      records = new Map<number, number>()
    const move = () => {
      const cell = cells[Math.floor(next() * cells.length)]
      if (held.delete(cell)) seats.release(cell)
      else {
        held.add(cell)
        seats.hold(cell)
      }
      const page = Math.floor(next() * flags.length)
      flags[page] = 1 - flags[page]
      if (next() < 0.7) run.sync()
      // A record of an object's, which no slot moves.
      const n = Math.floor(next() * cut.cutLinks[0].pageCount)
      writeRecord(run, n, 1 + Math.floor(next() * 1e6))
      records.set(n, infoWords(run)[(n * CLUSTER_INFO_BYTES) / 4])
    }
    for (const cell of cells.slice(0, 3)) {
      held.add(cell)
      seats.hold(cell)
    }
    run.sync()
    const { count } = cut.slots!,
      view = run.selection.cutTables()!.clusters
    const steps = await made(run, move)
    assert.ok(steps > 5, `${steps} steps: no task waits on the whole`)
    assert.equal(cut.slots!.count, count, 'none in place before a frame’s entry')
    assert.equal(run.selection.cutTables()!.clusters, view)
    // What moves once they are made, and before the frame that takes them.
    move()
    // Every record's longest edge, the device's own, as it measured them.
    const edges = edgeWords(run).map((_, n) => n + 1)
    edgeWords(run).set(edges)
    assert.ok(run.selection.commitGrownTables())
    for (const [n, value] of records)
      assert.equal(infoWords(run)[(n * CLUSTER_INFO_BYTES) / 4], value, `record ${n}`)
    assert.deepEqual(edgeWords(run).subarray(0, edges.length), edges)
    assert.ok(cut.slots!.count > count)
    assert.notEqual(run.selection.cutTables()!.clusters, view)
    for (let k = 0; k < 10; k++) move()
    flags.set(resident)
    run.sync()
    run.sync()
    const sat = cells.filter((cell) => run.slotOf(cell) >= 0)
    assert.ok(sat.length > 2 || held.size <= 2, `${sat.length} of ${held.size} seated`)
    assert.ok(run.sent(), `seed ${seed}: the device's records are the host's`)
    assert.deepEqual(run.drawn(), wholeDrawn(run.world, sat), `seed ${seed}`)
    run.selection.dispose()
  }
})

/** What the frame that puts the slots in place does: the words the host copies, the writes it sends and
 *  the commands it submits; `written` cluster records and seats moved while they were made. */
async function entryOf(resident: number, written = 0) {
  const run = await seatsOf(seedOf(5), 4),
    { cells, seats, flags, gpu } = run
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  flags.fill(resident)
  run.sync()
  assert.ok(seats.owed > 0 && !seats.waiting)
  await made(run)
  for (let n = 0; n < written; n++) writeRecord(run, n, 7)
  const before = [gpu.textureWrites.length, gpu.writes.length, gpu.submits.length]
  let words = 0
  const { set } = Float32Array.prototype
  Float32Array.prototype.set = function (from: ArrayLike<number>, at?: number) {
    words += from.length
    set.call(this, from, at)
  }
  try {
    run.selection.commitGrownTables()
  } finally {
    Float32Array.prototype.set = set
  }
  run.selection.dispose()
  const sent = [gpu.textureWrites.length, gpu.writes.length, gpu.submits.length]
  return { words, sent: sent.map((count, k) => count - before[k]) }
}

test('the frame that takes the slots pays what was written since, whatever is resident', async () => {
  const none = await entryOf(0),
    all = await entryOf(1)
  assert.deepEqual(all.sent, none.sent, 'as many writes and commands, every page resident or none')
  assert.equal(all.words, 0, 'no word of the tables is copied again')
  assert.ok(all.sent[0] <= 2, `${all.sent[0]} table writes: the new slots' bits, a set each`)
  assert.equal(all.sent[1], 0, 'no record is written again')
  const wrote = await entryOf(1, 3)
  assert.deepEqual(wrote.sent, all.sent, 'records written meanwhile are copied by the same command')
})

/** The device takes no cluster records past `room` slots more than the cut holds, from now on; how
 *  many it was asked. */
function refusing({ gpu, selection }: Run, room = 0) {
  const { device } = gpu,
    make = device.createBuffer.bind(device),
    size = selection.info.size + room * SLOT_CLUSTERS * CLUSTER_INFO_BYTES,
    asked = { count: 0 }
  device.createBuffer = (descriptor) => {
    if (descriptor.label === selection.info.label && descriptor.size > size) {
      asked.count++
      throw new Error('no room')
    }
    return make(descriptor)
  }
  return asked
}

test('a device that refuses more slots keeps the cut whole, and is asked again once 64 more are', async () => {
  // A world whose actors ask 64 slots more than most of the few held at first.
  const asks = ({ cut, placementsOf }: Run, cell: number) =>
      slotsOf(cut.worldSources[placementsOf.get(cell)![0]] as DagRoot),
    total = (of: Run) => of.cells.reduce((sum, cell) => sum + asks(of, cell), 0)
  let seed = 30,
    run = await seatsOf(seed, 8, 100)
  while (total(run) < 75) run = await seatsOf(++seed, 8, 100)
  const { seats } = run,
    cells = run.cells.sort((a, b) => asks(run, a) - asks(run, b)),
    asked = refusing(run)
  let [slots, growths, first] = [0, 0, 0]
  for (const cell of cells) {
    seats.hold(cell)
    slots += asks(run, cell)
    const { count } = asked,
      due = seats.owed > 0
    for (let image = 0; image < 3; image++) await made(run)
    assert.equal(run.selection.commitGrownTables(), false, 'none made')
    assert.equal(asked.count > count, due)
    if (!due) continue
    if (growths++) assert.ok(slots >= first + 64, `asked again at ${slots}, refused at ${first}`)
    first = slots
    assert.ok(asked.count - count <= 4, 'a room for as many again, then less')
  }
  assert.ok(growths === 2, `${growths} for ${slots} slots`)
  run.sync()
  const sat = cells.filter((cell) => run.slotOf(cell) >= 0)
  assert.deepEqual(run.drawn(), wholeDrawn(run.world, sat), 'the tables it holds are whole')
  run.selection.dispose()
})

test('a device that refuses the room ahead gives what it holds, and no actor waits', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { cells, seats, cut } = run
  // Twice the four asked is refused, half as many again taken.
  refusing(run, 2)
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  await made(run)
  assert.ok(run.selection.commitGrownTables())
  assert.equal(cut.slots!.count, 6)
  assert.equal(seats.owed, 0, 'not asked again at each image')
  seats.hold(cells[4])
  assert.deepEqual([seats.waiting, seats.owed], [0, 0])
  run.selection.dispose()
})

test('a cut released while its slots are made frees them', async (t) => {
  slowly(t)
  const run = await seatsOf(seedOf(3), 1),
    { gpu, selection, cells, seats } = run,
    held = gpu.buffers.length
  for (const cell of cells) seats.hold(cell)
  const copied = () => gpu.copies.length + gpu.textureCopies.length
  let [step, copies] = [0, 0]
  await made(run, () => {
    if (++step !== 3) return
    selection.dispose()
    copies = copied()
  })
  assert.ok(step >= 3 && copies > 0)
  assert.equal(copied(), copies, 'nothing is copied from the tables it let go')
  const beside = gpu.buffers.slice(held)
  assert.ok(beside.length >= 2)
  for (const buffer of beside) assert.ok(gpu.destroyed.includes(buffer), `${buffer.label} freed`)
  assert.equal(selection.commitGrownTables(), false)
})
