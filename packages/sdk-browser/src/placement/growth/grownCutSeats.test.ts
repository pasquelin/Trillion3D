// The world's HLOD actors in the slots of a session's cuts, on the kit's device: a cut made over a
// world larger than the room keeps slots for some of its actors, sized by the cells loaded, and where
// actors wait for one, a cut of more slots is made beside the running one — once a refusal, not at
// each image — and seats every loaded cell's as it takes its place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { cellWorld } from '../../geometry/hlod/cellWorld.fixture.ts'
import { hlodOf } from '../../geometry/hlod/worldHlod.fixture.ts'
import { worldSelectionRoots } from '../../geometry/hlod/worldRecords.ts'
import { openCapacity } from '../../geometry/dag/pack/packCapacity.ts'
import { createSessionCut } from '../../frame/prepare/cut.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { startGrownCut } from './grownCutStart.ts'

/** `cells` HLOD cells of no parent, each of an actor of `clusters` clusters: one actor's, cooked, at
 *  every cell. */
function flatWorld(cells: number, clusters: number, surface: PageRec['material']) {
  const shape = { sections: [[clusters]], rows: [0], parent: [-1] },
    { spec, ...cooked } = cellWorld(false, shape),
    dag = hlodOf(spec, cooked)
  const [actor] = worldSelectionRoots(dag, [surface], 1)
  const chain = {
    parent: new Int32Array(cells).fill(-1),
    layer: new Uint8Array(cells).fill(dag.chain.layer[0]),
    actor: new Uint8Array(cells).fill(dag.chain.actor[0]),
    rows: new Uint32Array(cells),
  }
  const roots = Array.from({ length: cells }, (_, cell) =>
    Object.assign(Object.create(actor) as typeof actor, { hlod: { ...actor.hlod, cell } }),
  )
  return { dag: { ...dag, chain }, roots }
}

test('a cut over a world larger than its room keeps slots for the cells loaded alone', async () => {
  const world = await session(2)
  try {
    const { rt } = world,
      objects = rt.layout.selectionRoots,
      { dag, roots: actors } = flatWorld(1500, 60, objects[0].pages[0].material)
    const loaded = new Set<number>(),
      { length: each } = actors[0].pages
    Object.assign(rt.context, { worldRoots: { dag, cells: () => loaded.values() } })
    const roots = [...objects, ...(actors as unknown as ClusterRoot<PageRec>[])]
    const cutOf = async () =>
      (await createSessionCut(rt, rt.gpu.device!, roots, openCapacity(roots))).cut!
    /** The clusters whose records `cut` keeps room for. */
    const recordsOf = (cut: Awaited<ReturnType<typeof cutOf>>) => cut.cutTables()!.infoCount
    const opened = await cutOf()
    // 65,536 clusters of slots, an open's room and the objects' own, for the 91,500 the world holds.
    assert.ok(opened.seats)
    assert.ok(recordsOf(opened) >= 65536 && recordsOf(opened) < 65536 + each + 4096 + 8)
    for (let cell = 0; cell < 600; cell++) loaded.add(cell)
    const grown = await cutOf()
    assert.ok(recordsOf(grown) >= 1200 * each && recordsOf(grown) < 1200 * each + 4096 + 8)
    for (let cell = 600; cell < 800; cell++) loaded.add(cell)
    // Twice what the cells hold is the whole world: packed whole, no larger than it was.
    const whole = await cutOf()
    assert.equal(whole.seats, undefined)
    for (const cut of [opened, grown, whole]) cut.dispose()
  } finally {
    await world.dispose()
  }
})

test('actors that wait for a slot ask a cut beside, asked again after a refusal once more wait', async () => {
  const world = await session(2)
  try {
    const { rt } = world,
      seats = { waiting: 2, hold() {} }
    Object.defineProperty(rt.run.gpuSelection!, 'seats', { value: seats })
    const { device } = rt.gpu
    rt.gpu.device = undefined
    assert.equal(startGrownCut(rt), false, 'made beside')
    await rt.growth?.making
    assert.equal(rt.growth?.ready, undefined, 'refused')
    rt.gpu.device = device
    startGrownCut(rt)
    assert.equal(rt.growth?.making, undefined, 'none asked again for as many')
    seats.waiting = 3
    startGrownCut(rt)
    await rt.growth?.making
    const made = rt.growth!.ready!.cut
    const held: number[] = []
    Object.defineProperty(made, 'seats', {
      value: { hold: (cell: number) => void held.push(cell) },
    })
    Object.assign(rt.context, { worldRoots: { cells: () => [4, 7].values() } })
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.equal(rt.run.gpuSelection, made)
    assert.deepEqual(held, [4, 7])
    Object.assign(rt.context, { worldRoots: undefined })
  } finally {
    await world.dispose()
  }
})
