// The world's HLOD actors in the slots of a session's cuts, on the kit's device: a cut made over a
// world larger than the room keeps slots for some of its actors, sized by the cells loaded; before
// they run out, a cut of more is made beside the running one — once a refusal, not at each image —,
// packed and its actors seated between the frames.
import test from 'node:test'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { cellWorld } from '../../geometry/hlod/cellWorld.fixture.ts'
import { hlodOf } from '../../geometry/hlod/worldHlod.fixture.ts'
import { worldSelectionRoots } from '../../geometry/hlod/worldRecords.ts'
import { dagRootCounts, openCapacity } from '../../geometry/dag/pack/packCapacity.ts'
import { createSessionCut } from '../../frame/prepare/cut.ts'
import { seatSteps, SLOT_FLOOR } from '../../frame/prepare/worldSeats.ts'
import { runInSlices, yieldToEventLoop } from '../../frame/scheduling.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { startGrownCut } from './grownCutStart.ts'

/** `cells` HLOD cells under a last one, of no actor, each of an actor of `clusters` clusters: one
 *  actor's, cooked, at every cell. */
function flatWorld(cells: number, clusters: number, surface: PageRec['material']) {
  const shape = { sections: [[clusters]], rows: [0], parent: [-1] },
    { spec, ...cooked } = cellWorld(false, shape),
    dag = hlodOf(spec, cooked)
  const [actor] = worldSelectionRoots(dag, [surface], 1)
  const each = <T extends Uint8Array | Int32Array>(into: T, value: number, last: number) => {
    into.fill(value)
    into[cells] = last
    return into
  }
  const [layer] = dag.chain.layer
  const chain = {
    parent: each(new Int32Array(cells + 1), cells, -1),
    layer: each(new Uint8Array(cells + 1), layer, layer + 1),
    actor: each(new Uint8Array(cells + 1), dag.chain.actor[0], 0),
    rows: new Uint32Array(cells + 1),
  }
  const roots = Array.from({ length: cells }, (_, cell) =>
    Object.assign(Object.create(actor) as typeof actor, { hlod: { ...actor.hlod, cell } }),
  )
  return { dag: { ...dag, chain }, roots: roots as unknown as ClusterRoot<PageRec>[] }
}

/** A session, a world of `cells` actors of sixty clusters beside its objects, and its cells loaded. */
async function worldSession(cells: number) {
  const world = await session(2),
    { rt } = world,
    objects = rt.layout.selectionRoots,
    { dag, roots } = flatWorld(cells, 60, objects[0].pages[0].material),
    loaded = new Set<number>()
  Object.assign(rt.context, { worldRoots: { dag, cells: () => loaded.values() } })
  return {
    ...{ world, rt, loaded, roots: [...objects, ...roots] },
    load(from: number, to: number) {
      for (let cell = from; cell < to; cell++) loaded.add(cell)
    },
  }
}

test('a cut over a world larger than its room keeps slots for the cells loaded alone', async () => {
  const { world, rt, roots, load } = await worldSession(1500)
  try {
    const cutOf = async (capacity?: ReturnType<typeof openCapacity>) =>
      (await createSessionCut(rt, rt.gpu.device!, roots, capacity)).cut!
    /** The clusters whose records `cut` keeps room for: its slots', an open's room and the objects'. */
    const recordsOf = (cut: Awaited<ReturnType<typeof cutOf>>) => cut.cutTables()!.infoCount
    const near = (count: number, slots: number) => count >= slots && count < slots + 4096 + 8
    const opened = await cutOf(openCapacity(roots))
    assert.ok(opened.seats)
    assert.ok(near(recordsOf(opened), 1024 * 64), 'the least room, of the 91,500 the world holds')
    load(0, 600)
    const grown = await cutOf(openCapacity(roots))
    assert.ok(near(recordsOf(grown), 1200 * 64), 'twice those loaded')
    // A device that refused the room is asked for what the loaded cells take, and no more.
    const exact = await cutOf({ ...dagRootCounts(roots), ahead: false })
    assert.ok(near(recordsOf(exact), 600 * 64), `${recordsOf(exact)}`)
    const bare = await cutOf()
    assert.equal(recordsOf(bare), recordsOf(exact), 'an open on the roots alone keeps slots too')
    assert.ok(bare.seats)
    load(600, 800)
    const whole = await cutOf(openCapacity(roots))
    assert.equal(whole.seats, undefined, 'twice what the cells hold is the world: packed whole')
    for (const cut of [opened, grown, exact, bare, whole]) cut.dispose()
  } finally {
    await world.dispose()
  }
})

test('a cut beside is packed, and its actors seated, between tasks: no frame waits on either', async () => {
  const { world, rt, roots, load } = await worldSession(3000)
  try {
    load(0, 700)
    let tasks = 0,
      made = false
    const { cut } = await createSessionCut(rt, rt.gpu.device!, roots, openCapacity(roots))
    const count = async () => {
      while (!made) {
        await yieldToEventLoop()
        tasks++
      }
    }
    // The packing alone, then the seats alone: each gives the thread back.
    const counting = count(),
      again = await createSessionCut(rt, rt.gpu.device!, roots, openCapacity(roots))
    const packing = tasks
    await runInSlices(seatSteps(rt.context, cut!))
    const seating = tasks - packing
    made = true
    await counting
    assert.ok(packing > 1, `${packing} tasks as it was packed`)
    assert.ok(seating > 1, `${seating} as its actors took their slots`)
    assert.equal(cut!.seats!.cells().length, 700)
    cut!.dispose()
    again.cut!.dispose()
  } finally {
    await world.dispose()
  }
})

/** The running cut's seats, `owed` slots of them asked. */
function owing(rt: Awaited<ReturnType<typeof session>>['rt'], owed: number) {
  const seats = { owed, hold() {}, cells: () => [] }
  Object.defineProperty(rt.run.gpuSelection!, 'seats', { value: seats })
  return seats
}

test('slots owed ask a cut beside, once; it seats the loaded cells before it takes its place', async () => {
  const world = await session(2)
  try {
    const { rt } = world,
      seats = owing(rt, 100),
      said: unknown[][] = []
    Object.assign(rt.context, { onContentRefused: (...words: unknown[]) => said.push(words) })
    const { device } = rt.gpu
    rt.gpu.device = undefined
    assert.equal(startGrownCut(rt), false, 'made beside')
    await rt.growth?.making
    assert.equal(rt.growth?.ready, undefined, 'refused')
    assert.match(String(said[0][0]), /HLOD actors/)
    rt.gpu.device = device
    startGrownCut(rt)
    assert.equal(rt.growth?.making, undefined, 'none asked again for as many')
    // None owed any more, then as many again: another day's need.
    seats.owed = 0
    startGrownCut(rt)
    seats.owed = 100
    startGrownCut(rt)
    await rt.growth?.making
    const made = rt.growth!.ready!.cut
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.equal(rt.run.gpuSelection, made)
  } finally {
    await world.dispose()
  }
})

test('the cut made beside holds the loaded cells’ actors before it can take its place', async () => {
  const { world, rt, roots, load } = await worldSession(76),
    { selectionRoots } = rt.layout,
    { clusters } = SLOT_FLOOR
  try {
    // A small world takes slots once the least room is lowered to 4,096 clusters.
    SLOT_FLOOR.clusters = 4096
    load(0, 10)
    appendAll(selectionRoots, roots.slice(selectionRoots.length))
    owing(rt, 100)
    startGrownCut(rt)
    await rt.growth?.making
    const { seats } = rt.growth!.ready!.cut
    assert.deepEqual(
      seats!.cells().sort((a, b) => a - b),
      Array.from({ length: 10 }, (_, cell) => cell),
    )
    assert.equal(seats!.waiting, 0)
  } finally {
    SLOT_FLOOR.clusters = clusters
    selectionRoots.length = 2
    await world.dispose()
  }
})

test('a room past what is asked, refused, is asked again once much more is', async () => {
  const world = await session(2)
  try {
    const { rt } = world
    owing(rt, 100)
    // The device refuses the first cut asked, the one with room ahead.
    const device = rt.gpu.device!,
      make = device.createBuffer.bind(device)
    let refused = 0
    device.createBuffer = (descriptor) => {
      if (refused++ === 0) throw new Error('no room')
      return make(descriptor)
    }
    startGrownCut(rt)
    await rt.growth?.making
    device.createBuffer = make
    assert.ok(rt.growth!.ready, 'made at what is asked')
    assert.equal(rt.growth!.refusedSeats, 100)
  } finally {
    await world.dispose()
  }
})
