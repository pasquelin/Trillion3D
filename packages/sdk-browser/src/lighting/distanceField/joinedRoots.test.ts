// The actors the cut draws come and go as the view moves, a few an image: the distance fields' table and the
// surface atlas's placements read their stand-ins again, not the thousands of roots of the cut, and hold
// what a table that read every root at that image holds.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'
import { lcgWord } from '../../../../math/src/sequence/seeded.fixture.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import {
  cacheOf,
  disposeMade,
  MESH_SEVEN,
  placementsOf,
} from '../surfaceAtlas/placements.fixture.ts'
import { createAtlasState } from './atlasState.ts'
import { createHlodObjects } from './hlodObjects.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'

type Root = { -readonly [K in keyof TrackedRoot]: TrackedRoot[K] }

afterEach(disposeMade)

const CELLS = 12
const fieldOf = (mesh: number, hlodCell: boolean) =>
  ({ mesh, hlodCell, min: [-1, -1, -1], max: [1, 1, 1] }) as unknown as MeshField
const imprintsOf = (mesh: number, hlodCell: boolean) => ({ ...MESH_SEVEN, mesh, hlodCell })
const cells = Array.from({ length: CELLS }, (_, cell) => cell)
const FIELDS = [fieldOf(7, false), ...cells.map((cell) => fieldOf(cell, true))]
const IMPRINTS = [imprintsOf(7, false), ...cells.map((cell) => imprintsOf(cell, true))]

/** A distance fields' table and a surface atlas's placements, brought level with a list of roots. */
function tables() {
  const tracker = createObjectTracker(new Map([[7, [FIELDS[0]]]]), createAtlasState())
  const cache = cacheOf(),
    placements = placementsOf(IMPRINTS)
  return {
    ...{ tracker, cache, placements },
    sync(list: readonly TrackedRoot[], ranks = 0) {
      tracker.sync(list, () => false, 0, 1e9, rootsRevision(), writtenRank, ranks)
      placements.sync(cache, list, 0, () => 1, false, 0)
    },
  }
}

/** `count` roots of mesh 7, a metre apart, then two instances of the chain of `CELLS` cells, each actor of two
 *  roots; `drawn` holds the actors the cut draws, as `instance:cell`, and `read` the roots asked what they place. */
function scene(count: number) {
  const read = new Set<Root>(),
    drawn = new Set<string>(),
    rows = createPlacementRows(2)
  const roots: Root[] = Array.from({ length: count }, (_, x) => {
    const root: Root = { world: { elements: translation(x) }, worldAt: 0 }
    return Object.defineProperty(root, 'mesh', { get: () => (read.add(root), 7), enumerable: true })
  })
  for (const index of [0, 1])
    for (const cell of [...cells, ...cells])
      roots.push({
        world: { elements: translation(-10 - index) },
        ...{ worldAt: 0, hlod: { cell, layer: 1 }, placement: { rows, index } },
      })
  const hlod = createHlodObjects(FIELDS)
  const cut = { draws: (instance: number, cell: number) => drawn.has(`${instance}:${cell}`) }
  const turn = (instance: number, cell: number) => {
    const actor = `${instance}:${cell}`
    if (!drawn.delete(actor)) drawn.add(actor)
  }
  return { roots, read, drawn, turn, join: (ranks = 0) => hlod.join(roots, cut, ranks) }
}

test('an actor that turns has its stand-ins read, no root of the cut', () => {
  const { read, turn, join } = scene(2000)
  const { tracker, placements, sync } = tables()
  sync(join())
  assert.equal(read.size, 2000, 'the first read is of them all')
  for (const [instance, cell] of [
    [0, 3],
    [1, 3],
    [0, 5],
    [0, 3],
    [1, 3],
    [0, 5],
  ]) {
    turn(instance, cell)
    read.clear()
    sync(join())
    assert.equal(read.size, 0, `actor ${cell} of instance ${instance}`)
    assert.equal(tracker.objects.length, placements.count)
  }
  assert.equal(placements.count, 2000, 'every actor left')
  join(1)
  read.clear()
  sync(join(1), 1)
  assert.equal(read.size, 2000, 'ranks that name other roots have them all read')
})

/** What the two tables hold, whatever their order: by placement, all that a record or a capture reads of it. */
function heldBy({ tracker, cache, placements }: ReturnType<typeof tables>, list: readonly Root[]) {
  const places = new Map(list.map((root, place) => [root, place]))
  const objects = tracker.objects.map((entry) =>
    JSON.stringify([
      ...[places.get(entry.root as Root), entry.rank, entry.instance, entry.field.mesh],
      ...[entry.version, entry.visible, entry.parked, [...entry.box], [...entry.world]],
    ]),
  )
  const told = [...cache.placements.values()].map(({ id, world, mesh, visible }) =>
    JSON.stringify([
      ...[placements.rootsOf(id).map((root) => places.get(root as Root)), mesh.mesh, visible],
      ...[placements.ranksOf(id, list), [...world]],
    ]),
  )
  return { objects: objects.sort(), told: told.sort(), count: placements.count }
}

test('whatever turns, moves and hides in one image, the tables hold what a whole read would', () => {
  let turned = 0
  for (const seed of [1, 2, 3, 5, 8, 13]) {
    const word = lcgWord(seed),
      { roots, drawn, turn, join } = scene(150)
    const engine = tables(),
      /** The records as the GPU holds them: those listed written, the others as they were. */
      written: unknown[] = []
    for (let image = 0; image < 60; image++) {
      for (let k = word() % 4; k > 0; k--, turned++) turn(word() % 2, word() % CELLS)
      for (let k = word() % 3; k > 0; k--) {
        // The two roots of an actor stand and show together, as the primitives of one mesh do.
        const first = word() % (150 + 2 * CELLS),
          at = first < 150 ? first : first + (first < 150 + CELLS ? 0 : CELLS),
          named = word() % 8 > 0,
          y = word() % 3
        for (const rank of at < 150 ? [at] : [at, at + CELLS]) {
          const root = roots[rank]
          if (y) {
            ;(root.world.elements as Float64Array)[13] = y
            worldMoved(root, named ? rank : undefined)
          } else {
            root.hidden = !root.hidden
            rootWritten(rank)
          }
        }
      }
      const list = join() as readonly Root[],
        fresh = tables()
      engine.sync(list)
      // The atlas may owe a placement met by another a read at the next image, which finds the list the same.
      engine.sync(list)
      fresh.sync(list)
      assert.deepEqual(heldBy(engine, list), heldBy(fresh, list), `seed ${seed}, image ${image}`)
      const { objects } = engine.tracker
      const recordOf = ({ root, instance, world, visible }: (typeof objects)[number]) =>
        JSON.stringify([list.indexOf(root as Root) < 0, instance, [...world], visible])
      for (const at of engine.tracker.takeUpload()) written[at] = recordOf(objects[at])
      written.length = objects.length
      assert.deepEqual(written, objects.map(recordOf), `records, seed ${seed}, image ${image}`)
    }
    assert.ok(drawn.size < 2 * CELLS)
  }
  assert.ok(turned > 300, `${turned} actors turned`)
})

test('roots added once the stand-ins left are placed, and those added while they stand', () => {
  const { roots, turn, join } = scene(100),
    engine = tables(),
    list = () => join(roots.length) as readonly Root[]
  const syncs = () => {
    const now = list(),
      fresh = tables()
    engine.sync(now)
    fresh.sync(now)
    assert.deepEqual(heldBy(engine, now), heldBy(fresh, now))
    return engine.placements.count
  }
  const add = (x: number) =>
    roots.push({ mesh: 7, world: { elements: translation(x) }, worldAt: 0 } as Root)
  assert.equal(syncs(), 100)
  turn(0, 3)
  assert.equal(syncs(), 101)
  turn(0, 3)
  assert.equal(syncs(), 100)
  add(200)
  add(201)
  assert.equal(syncs(), 102, 'added once they left')
  turn(1, 4)
  syncs()
  add(202)
  add(203)
  assert.equal(syncs(), 105, 'added while one stands')
})

test('a radius changed while nothing moves is read again: roots over it leave, and come back', () => {
  const { roots } = scene(10),
    { tracker } = tables()
  const held = (maxRadius: number) => {
    tracker.sync(roots, () => false, 0, maxRadius, rootsRevision(), writtenRank)
    return tracker.objects.length
  }
  assert.deepEqual([1e9, 0.5, 0.5, 1e9].map(held), [10, 0, 0, 10])
})
