// Each input the primed draw's far-field set reads changed alone between two images, by its own
// writer in the engine, and the set read is the walk of every root (`oracle`): a table grown — a
// model's, a partition's, a world's batch's — and its roots repointed, a page list let go, a row's
// source written by each of its writers — one a moving mesh takes hidden, which moves no drawn
// root —, a row's flag, a node's flag, a placement's node looked up. A grown table's roots are
// repointed as the session's growth repoints them (`growRowRoots`), and the roots joined after a
// model's table grew pushed as the cut's join pushes them, replayed: the growth, the join and the
// compaction themselves are a session's (`primeFarFieldSession.test.ts`). And a hundred images
// whose poses alone move walk the roots once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  createPlacementRows,
  seatFarField,
  writePlacementRow,
  type PlacementRows,
} from '../../placement/rows/rows.ts'
import { seatOn, unseat } from '../../session/world/seats.ts'
import { createWorldBatches } from '../../session/world/batches.ts'
import { createWorldRanks } from '../../session/world/ranks.ts'
import { cutOf, entry, wear } from '../../session/world/batches.fixture.ts'
import { seatRow } from '../../geometry/partition/placements.ts'
import { sizeRows } from '../../geometry/partition/rows.ts'
import { leaveCatalogue } from '../prepare/catalogueGrowth.ts'
import { growRowRoots } from '../../placement/growth/growth.ts'
import { followPlacementRows } from '../../placement/update.ts'
import { PlacedRow } from '../../session/world/models/placedRows.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { farFieldOf, type FarField } from './primeFarField.ts'
import { oracle, pagesOf, rootOf, runtimeOf } from './primeFarField.fixture.ts'
import {
  PLACED_RANK,
  readAgainst,
  rootsOf,
  rowRoot,
  worldOf,
  type Root,
  type World,
} from './primeFarFieldWriters.fixture.ts'

/** `change` played alone between two reads of `world`'s set, each the walk's: the two sets. */
function alone(world: World, label: string, change: () => void) {
  const before = readAgainst(world, `${label}, before`)
  change()
  return { before: before.got, after: readAgainst(world, `${label}, after`, before).got }
}

/** The root of the first mesh at its own world that is far-field. */
const farRoot = (world: World) =>
  rootsOf(world).find((root) => !root.placement && root.pages[0]?.drawSource?.node?.farField)!

/** A page list of `node` whose reads of its node `counted` counts. */
function countedPages(counted: { reads: number }, node?: Mesh) {
  const drawSource = {
    get node() {
      counted.reads++
      return node
    },
  }
  return [{ drawSource }] as unknown as PageRec[]
}

test('a model’s table grown repoints its roots, replayed: read by value; the join after', () => {
  const world = worldOf(3),
    { model } = world,
    roots = rootsOf(world)
  model.draw(0, world.meshes[0])
  let added: Root[] = []
  const { before, after } = alone(world, 'repointed', () => {
    const from = model.rows
    model.rows = model.grown(2 * from.capacity)
    added = growRowRoots(roots, from, model.rows)
  })
  assert.equal(after, before, 'the same sources and flags at the same rows: the record it was')
  const joined = alone(world, 'its roots joined', () => {
    for (const root of added) roots.push(root)
  })
  assert.equal(joined.after.count, before.count, 'its new rows draw the file’s mesh, of no flag')
})

test('a partition’s table grown (`sizeRows`), none joining, repointed, replayed: no walk', () => {
  const world = worldOf(14),
    roots = rootsOf(world),
    counted = { reads: 0 }
  // A row far-field by its flag alone, one by its source alone, and a root whose page list counts
  // the walks.
  seatRow(world.placed, 2, -1, undefined, undefined, true)
  seatRow(world.placed, 3, -1, [world.meshes[0]])
  roots.push(rootOf(countedPages(counted)))
  let walks = -1
  const { before, after } = alone(world, 'grown', () => {
    const from = world.link.placements!
    sizeRows(new Map([[PLACED_RANK, world.placed]]), new Map([[PLACED_RANK, 2 * from.capacity]]))
    growRowRoots(roots, from, world.link.placements!)
    const at = counted.reads
    farFieldOf(world.rt)
    walks = counted.reads - at
  })
  assert.equal(walks, 0, 'its roots read by value')
  assert.equal(after, before, 'its rows’ flag and source kept, with their columns: the record')
})

test('a world’s batch grown (`size`) repoints its roots, replayed: they read its owners', () => {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks()),
    cut = cutOf('grown'),
    far = new Mesh()
  far.farField = true
  batches.seat(far, cut, entry)
  const [batch] = batches.reopen(),
    from = batch.rows!,
    pages = pagesOf(),
    roots = Array.from({ length: from.capacity }, (_, index) => rowRoot(from, index, pages)),
    world = { rt: runtimeOf(roots) }
  const before = readAgainst(world, 'seated')
  // A mesh waits for a row: the session grows the batch in place, its roots read the new rows.
  batches.seat(new Mesh(), cut, entry)
  const grown = batches.growHeld(() => {}, {
    growsInPlace: () => true,
    growPlacements: (was, to) => void growRowRoots(roots, was, to),
  })
  assert.deepEqual(grown, [batch], 'grown in place')
  const after = readAgainst(world, 'grown', before)
  const counts = [before.got.count, after.got.count]
  assert.deepEqual(counts, [1, 1], 'its far-field mesh read at its row, before and after')
})

test('a page list the catalogue lets go reads its node as none: the records let go', () => {
  const world = worldOf(4),
    root = farRoot(world)
  const { before, after } = alone(world, 'let go', () => leaveCatalogue(world.rt, root.pages))
  assert.equal(after.count, before.count - 1)
})

test('a world’s row its mesh is seated on (`seatOn`, `own`) reads it: the rows’ moves', () => {
  const world = worldOf(5)
  const { before, after } = alone(world, 'seated', () => {
    seatOn(world.state, world.meshes[0], world.batches[0])
  })
  assert.equal(after.count, before.count + 1)
})

test('a world’s row its mesh leaves (`unseat`, `park`) reads none: the rows’ moves', () => {
  const world = worldOf(6)
  seatOn(world.state, world.meshes[0], world.batches[0])
  const { before, after } = alone(world, 'unseated', () => unseat(world.state, world.meshes[0]))
  assert.equal(after.count, before.count - 1)
})

test('a row a mesh drawn elsewhere takes hidden moves no drawn root, and reads its mesh', () => {
  const world = worldOf(7),
    { state, batches } = world,
    mesh = world.meshes[0],
    roots = rootsOf(world),
    rows = batches[1].rows!
  seatOn(state, mesh, batches[0])
  followPlacementRows(roots, rows, 0, rows.capacity - 1)
  const { before, after } = alone(world, 'taken hidden', () => {
    seatOn(state, mesh, batches[1])
    // No drawn root moved: the engine tells the scene no move (`updateWebgpuPlacements`).
    assert.equal(followPlacementRows(roots, rows, 0, rows.capacity - 1), false)
  })
  assert.equal(after.count, before.count + 1, 'its hidden row draws the far-field mesh too')
})

test('a model’s row drawn from another object (`draw`) reads it: the rows’ moves', () => {
  const world = worldOf(8)
  const { before, after } = alone(world, 'drawn', () => world.model.draw(2, world.meshes[0]))
  assert.equal(after.count, before.count + 1)
})

test('a model’s rows forgotten (`forget`) read the file’s mesh again: the rows’ moves', () => {
  const world = worldOf(9)
  world.model.draw(2, world.meshes[0])
  world.model.draw(3, world.meshes[3])
  const { before, after } = alone(world, 'forgotten', () => world.model.forget(1, 4))
  assert.equal(after.count, before.count - 2)
})

test('a streamed cell’s row seated on a node’s mesh (`seatRow`) reads it: the rows’ moves', () => {
  const world = worldOf(10)
  const { before, after } = alone(world, 'seated', () => {
    seatRow(world.placed, 2, -1, [world.meshes[0]])
  })
  assert.equal(after.count, before.count + 1)
})

test('a row’s flag (`seatFarField`) is read: the rows’ moves', () => {
  const world = worldOf(11)
  const { before, after } = alone(world, 'flagged', () => seatFarField(world.model.rows, 3, true))
  assert.equal(after.count, before.count + 1)
})

test('a node’s flag (`farField`) is read: the flags’ edits', () => {
  const world = worldOf(12)
  const { before, after } = alone(world, 'flagged', () => {
    world.meshes[7].farField = true
  })
  assert.equal(after.count, before.count + 1)
})

test('a node a placement looks up (`nodeOf`) holds its mesh’s flag: the set it was', () => {
  const world = worldOf(13),
    { loaded, drawn } = loadedModel([{ meshes: 0 }]),
    [mesh] = drawn
  mesh.name = 'mesh'
  mesh.farField = true
  world.model.draw(4, new PlacedRow(loaded, mesh))
  const { before, after } = alone(world, 'looked up', () => {
    // The placement's first look-up of the mesh builds its node (`LoadedModel.nodeOf`).
    assert.ok(loaded.getObjectByName('mesh'))
  })
  assert.equal(after, before, 'its node holds the mesh’s flag: the record it was')
})

/** A drive's cut: `tables` tables of 16 rows, the rows of each drawn from one mesh — one table in
 *  three far-field —, and the mesh at its own world too; each page list counts the reads of its
 *  node (`reads`): a walk of the roots reads each, a set held none. */
function drive(tables: number) {
  const counted = { reads: 0 },
    pages = (node?: Mesh) => countedPages(counted, node)
  const roots: Root[] = [],
    rows: PlacementRows[] = [],
    meshes: Mesh[] = []
  for (let t = 0; t < tables; t++) {
    const mesh = new Mesh()
    mesh.farField = t % 3 === 0
    const table = createPlacementRows(16, new Array<Mesh>(16).fill(mesh))
    const shared = pages()
    for (let index = 0; index < 16; index++) roots.push(rowRoot(table, index, shared))
    roots.push(rootOf(pages(mesh)))
    rows.push(table)
    meshes.push(mesh)
  }
  return { rt: runtimeOf(roots), rows, meshes, counted }
}

test('a hundred images whose poses alone move walk the roots once', () => {
  const { rt, rows, meshes, counted } = drive(6),
    matrix = new Float64Array(16)
  let walks = 0,
    last: FarField | undefined
  for (let image = 0; image <= 100; image++) {
    // What a drive moves at each image: every row's pose, each node's pose and world, the scene.
    matrix[12] = image
    for (const table of rows)
      for (let row = 0; row < 16; row++)
        writePlacementRow(table, row, matrix, true, table.casting[row])
    for (const mesh of meshes) {
      mesh.position.x = image
      mesh.matrixWorldNeedsUpdate = true
    }
    rt.run.gate.revisions.scene++
    const at = counted.reads,
      got = farFieldOf(rt)
    if (counted.reads > at) walks++
    const want = oracle(rt)
    assert.equal(got.count, want.count, `image ${image}: the count`)
    assert.deepEqual(got.bits, want.bits, `image ${image}: the bits`)
    if (last) assert.equal(got, last, `image ${image}: the set held`)
    last = got
  }
  console.log(`TRY walks of the roots over 101 images whose poses alone move: ${walks}`)
  assert.equal(walks, 1, 'the first image walks the roots, and no other')
})
