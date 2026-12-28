// The world's HLOD actors in the slots of a session's cuts, on the kit's device: a cut made over a
// world larger than the room keeps slots for some of its actors, sized by the cells loaded; one
// made beside the running one is packed, and its actors seated, between the frames.
import test from 'node:test'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import assert from 'node:assert/strict'
import { primitive, session } from '../append/appendSession.fixture.ts'
import { cellWorld } from '../../geometry/hlod/cellWorld.fixture.ts'
import { hlodOf } from '../../geometry/hlod/worldHlod.fixture.ts'
import { worldSelectionRoots } from '../../geometry/hlod/worldRecords.ts'
import { dagRootCounts, openCapacity } from '../../geometry/dag/pack/packCapacity.ts'
import { createSessionCut } from '../../frame/prepare/cut.ts'
import { seatSteps } from '../../frame/prepare/worldSeats.ts'
import { runInSlices, yieldToEventLoop } from '../../frame/scheduling.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { askNodeRoom, growing } from './growthOf.ts'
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
  const none = () => () => {},
    hold = { dag, cells: () => loaded.values(), held: () => [], watch: none, watchCells: none }
  Object.assign(rt.context, { worldRoots: hold })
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

test('the cut made beside holds the loaded cells’ actors before it can take its place', async () => {
  const { world, rt, roots, load } = await worldSession(76),
    { selectionRoots } = rt.layout
  try {
    // A small world takes slots once the least room is lowered to 4,096 clusters.
    rt.context.slotFloor = 4096
    load(0, 10)
    appendAll(selectionRoots, roots.slice(selectionRoots.length))
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth?.making
    const { seats } = rt.growth!.ready!.cut
    assert.deepEqual(
      seats!.cells().sort((a, b) => a - b),
      Array.from({ length: 10 }, (_, cell) => cell),
    )
    assert.equal(seats!.waiting, 0)
  } finally {
    selectionRoots.length = 2
    await world.dispose()
  }
})

test('a row whose geometry changes, an actor that leaves and one that arrives while a cut is packed', async (t) => {
  const { world, rt, roots, loaded, load } = await worldSession(76),
    { selectionRoots } = rt.layout
  try {
    rt.context.slotFloor = 4096
    load(0, 10)
    // The world's actors join as the rows a scene gains, their pages filed first (`growCatalogue`).
    const actors = roots.slice(selectionRoots.length)
    for (const { pages } of actors) rt.setup.tracking.append([...pages])
    appendAll(growing(rt).roots, actors)
    const [opened] = rt.context.draws,
      rows = selectionRoots.slice(0, 2)
    askNodeRoom(rt)
    // Each step of the packing gives a task back.
    let now = performance.now()
    const clock = t.mock.method(performance, 'now', () => (now += 2))
    startGrownCut(rt)
    let steps = 0,
      making = true
    const made = rt.growth!.making!.then(() => (making = false))
    const joining: ReturnType<typeof world.add>[] = []
    while (making) {
      await yieldToEventLoop()
      if (++steps !== 5) continue
      // The opened row wears another geometry: it is let go, and one of the new geometry joins.
      releaseWebgpuPlacements(rt, opened)
      joining.push(world.add(1, primitive(8, 'other'), true))
      loaded.delete(0)
      loaded.add(10)
    }
    assert.ok(steps > 20, `${steps} tasks`)
    clock.mock.restore()
    await made
    for (const { refused } of await Promise.all(joining)) assert.equal(refused, undefined)
    startGrownCut(rt)
    await rt.growth!.making
    startGrownCut(rt)
    // One more of each once its actors are seated, before it takes its place.
    loaded.delete(1)
    loaded.add(11)
    assert.ok(adoptGrownCut(rt), 'adopted')
    const cut = rt.run.gpuSelection!,
      { seats } = cut,
      tables = cut.cutTables()!,
      cells = [...loaded].sort((a, b) => a - b)
    assert.deepEqual(
      seats!.cells().sort((a, b) => a - b),
      cells,
    )
    assert.equal(seats!.waiting, 0)
    selectionRoots.forEach((root, w) => {
      assert.equal(tables.cutLinks[w].pageCount, root.pages.length, `rank ${w}'s own pages`)
      const cell = root.hlod?.cell
      if (cell !== undefined) assert.equal(seats!.seated(w), loaded.has(cell), `cell ${cell}`)
    })
    // The row is drawn of its new geometry, at the rank its root took; the old one of none.
    const [joined] = selectionRoots.filter((root) => root.pages[0].url === 'other')
    assert.ok(joined && !joined.left, 'the new geometry has its rank')
    assert.ok(rows.every((root) => root.left))
  } finally {
    await world.dispose()
  }
})
