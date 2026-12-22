// The world's HLOD actors take the slots of a packing in turn. On generated worlds (`worldScenario`),
// whatever actors sat in the slots before, the kernel draws of the actors seated page for page what it
// draws of the world packed whole; no base ever moves, and the tables keep their length.
import test from 'node:test'
import assert from 'node:assert/strict'
import { UNSEATED } from '../../selection/placements.ts'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { CELL_DRAW } from '../worlds/worldLinks.ts'
import type { DagRoot } from '../types.ts'
import { atOnce } from '../../../frame/scheduling.ts'
import { fitsDagRoots } from './packAppend.ts'
import { drawnBy, packings } from './packSlots.fixture.ts'
import { seatActor, slotRoom, slotsOf, unseatActor } from './packSlots.ts'

test('whatever sat there before, an actor in a slot draws as packed whole; no base moves', () => {
  let [compared, swaps] = [0, 0]
  for (let seed = 1; swaps < 1000; seed++) {
    const world = packings(seed, 2),
      { s, whole, cut, placementsOf } = world,
      cells = [...placementsOf.keys()]
    if (cells.length < 3) continue
    const next = seeded(seed),
      sat: (number | undefined)[] = [undefined, undefined]
    assert.deepEqual(
      cut.pageIndex.baseOfRoot,
      whole.pageIndex.baseOfRoot,
      'the ranks of a whole one',
    )
    const lengths = [cut.nodes.length, cut.clusters.length, cut.coldWords.length, cut.shares.length]
    for (let k = 0; k < 20; k++, swaps++) {
      const at = Math.floor(next() * 2),
        free = cells.filter((cell) => !sat.includes(cell)),
        cell = free[Math.floor(next() * free.length)]
      if (sat[at] !== undefined) unseatActor(cut, at, placementsOf.get(sat[at]!)!)
      sat[at] = cell
      seatActor(cut, at, placementsOf.get(cell)!)
      for (const w of placementsOf.get(cell)!) cut.rootNodes[w] = cut.rootBases[w]
    }
    // The world whole draws the actors seated alone, the others' words down.
    for (const [cell, ws] of placementsOf)
      if (!sat.includes(cell)) for (const w of ws) whole.rootNodes[w] = NO_INDEX
    const drawn = drawnBy(cut, world)
    assert.deepEqual(drawn, drawnBy(whole, world), `seed ${seed}`)
    compared += sat.reduce<number>(
      (sum, cell) => sum + Number((s.states[cell!] & CELL_DRAW.hlod) !== 0),
      0,
    )
    assert.deepEqual(
      [cut.nodes.length, cut.clusters.length, cut.coldWords.length, cut.shares.length],
      lengths,
    )
    assert.deepEqual(cut.pageIndex.baseOfRoot, whole.pageIndex.baseOfRoot, 'no base moved')
    for (const [cell, ws] of placementsOf)
      for (const w of ws) assert.equal(cut.infoShift[w] === UNSEATED, !sat.includes(cell))
  }
  assert.ok(compared > 20, `${compared} actors drawn`)
})

test('actors of several slots take them in a row, and draw as packed whole', () => {
  let [compared, wide] = [0, 0]
  for (let seed = 1; compared < 60; seed++) {
    const world = packings(seed, 40, 30),
      { whole, cut, placementsOf } = world
    if (placementsOf.size < 2) continue
    const sat = new Set<number>()
    // From the first to the last, then half let go and taken again elsewhere.
    let at = 0
    for (const [cell, ws] of placementsOf) {
      const taken = slotsOf(cut.worldSources[ws[0]] as DagRoot)
      if (at + taken > 40) break
      seatActor(cut, at, ws)
      for (const w of ws) cut.rootNodes[w] = cut.rootBases[w]
      assert.deepEqual([...cut.slots!.heads.subarray(at, at + taken)], new Array(taken).fill(at))
      sat.add(cell)
      wide += Number(taken > 1)
      at += taken
    }
    for (const [cell, ws] of placementsOf)
      if (!sat.has(cell)) for (const w of ws) whole.rootNodes[w] = NO_INDEX
    assert.deepEqual(drawnBy(cut, world), drawnBy(whole, world), `seed ${seed}`)
    compared++
  }
  assert.ok(wide > 20, `${wide} actors of several slots`)
})

test('an actor its slots do not hold is refused, and nothing is written', () => {
  const { cut, placementsOf } = packings(2, 1),
    ws = placementsOf.values().next().value!,
    slots = cut.slots!
  const before = cut.nodes.slice(),
    { nodes } = slots
  slots.nodes = 0
  assert.throws(() => seatActor(cut, 0, ws), /SLOT_TOO_SMALL/)
  slots.nodes = nodes
  assert.throws(() => seatActor(cut, 1, ws), /SLOT_TOO_SMALL/, 'past the last slot')
  assert.deepEqual(cut.nodes, before)
  assert.equal(cut.infoShift[ws[0]], UNSEATED)
})

test('an actor always loaded, which nothing coarser stands for, takes no slot and never waits', () => {
  let tops = 0
  for (let seed = 1; tops < 20; seed++) {
    const { cut, roots } = packings(seed, 1),
      { parent } = cut.world!
    roots.forEach(({ hlod }, w) => {
      if (!hlod) return
      assert.equal(cut.infoShift[w] === UNSEATED, parent[hlod.cell] >= 0)
      tops += Number(parent[hlod.cell] < 0)
    })
  }
})

test('the names kept for slots to come are no room for a root that joins', () => {
  const { cut, whole, s } = packings(30, 8, 100)
  assert.ok(cut.pageCount > whole.pageCount, 'names for the slots to come')
  // A primitive of 64 pages, placed as often as the room holds.
  const [object] = s.objects,
    wide = { ...object, pages: new Array<(typeof object.pages)[0]>(64).fill(object.pages[0]) },
    room = Math.floor((whole.pageCount - whole.live!.pages) / 64)
  assert.ok(fitsDagRoots(cut, new Array<DagRoot>(room).fill(wide)))
  assert.equal(fitsDagRoots(cut, new Array<DagRoot>(room + 1).fill(wide)), false)
})

/** Cell `cell`'s actor, of `clusters` clusters and as many nodes. */
const actorOf = (clusters: number, cell: number) =>
  ({
    hlod: { cell, layer: 1 },
    pages: new Array(clusters).fill({}),
    culling: { nodes: new Float64Array(clusters), stride: 1 },
  }) as unknown as DagRoot
/** A chain of `cells` cells, each under another; `tops` under none. */
const under = (cells: number, tops: readonly number[] = []) => ({
  parent: Int32Array.from({ length: cells }, (_, cell) => (tops.includes(cell) ? -1 : cells)),
})
const none = new Set<number>()

test('the slots kept follow the cells loaded, and a world as small as its slots is packed whole', () => {
  // 50 actors of one slot, 50 of four.
  const roots = Array.from({ length: 100 }, (_, cell) => actorOf(cell % 2 ? 60 : 200, cell)),
    chain = under(100)
  // Placed twice: an actor counts once.
  const twice = [...roots, ...roots],
    countOf = (wanted: ReadonlySet<number>, room: number, ahead: boolean) =>
      atOnce(slotRoom(twice, chain, { wanted, room, ahead }))?.count
  assert.deepEqual(atOnce(slotRoom(twice, chain, { wanted: none, room: 1280, ahead: true })), {
    // The actors' clusters, and twice their 250 slots at most.
    ...{ count: 20, nodes: 60, clusters: 13000, most: 500 },
  })
  assert.equal(countOf(new Set([0, 1, 2, 3, 4, 5]), 1280, true), 30, 'twice those loaded')
  assert.equal(countOf(new Set([0, 1, 2, 3, 4, 5]), 1280, false), 15, 'those loaded alone')
  assert.equal(countOf(none, 1280, false), 20, 'none loaded yet: the least room')
  assert.equal(countOf(none, 1, true), 4, 'the largest actor at least')
  assert.equal(countOf(none, 1 << 16, true), undefined, 'the least room holds it whole')
  assert.equal(countOf(new Set(roots.keys()), 1280, true), undefined, 'every cell loaded')
  assert.equal(
    atOnce(
      slotRoom(twice, under(100, [...roots.keys()]), { wanted: none, room: 1280, ahead: true }),
    ),
    undefined,
    'every actor always loaded',
  )
})
