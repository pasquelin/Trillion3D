// What a pass beside the cut reads of its tables (`cutReaders`): a reading is one object while each
// of its fields holds, and a new one from the first read after one moved — a view a growth made
// again, the tree a packing woke, the levels the residency reaches, the placements its roots fill,
// the links an append laid, the list grown, the caps held anew —, the reading handed out before
// keeping what it read; the placement tree's shape, which the shadow views' descent reads every
// frame, is made once a tree. Defect this test catches: a reading or a shape made anew at each
// read (allocations every frame), a reading kept past a field that moved (stale tables), or one
// rewritten under the reader that keeps it (`lighting/rays/rayRecords.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutReaders, type CutTables } from './cutReaders.ts'
import { placementTreeShape, type PlacementTree } from '../placement/placementTree.ts'
import type { DagResources } from '../resources.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'

const table = () => ({ view: {} as GPUTextureView })

/** What a packing holds that the readings read, beside what `stubOf` sets. */
type Packed = {
  placementTree?: PlacementTree
  residentLevels?: () => number
  live?: { worlds: number; pages: number }
  cutLinks?: unknown[]
}

/** A cut's resources over `packed`: only what its readers read, every field free to move. */
const stubOf = (packed: Packed) => ({
  cutTables: { nodes: table(), clusters: table(), cold: table() },
  frames: { rows: table(), worlds: table() },
  treeTable: table(),
  packed: Object.assign(packed, {
    worldCount: 5000,
    cutLinks: packed.cutLinks ?? [],
    shares: [] as number[],
    recordShift: new Uint32Array(1),
    recordCount: 1,
    infoShift: new Uint32Array(1),
    infoCount: 1,
  }),
  levelSizes: new Uint32Array(4),
  uniformData: new Float32Array(4),
  pageCount: 1,
  blockCount: 1,
  listCap: 1,
  listCaps: {},
})
const readersOf = (stub: ReturnType<typeof stubOf>, live = true) =>
  cutReaders({ resources: stub as unknown as DagResources }, () => live)

/** The shape `tree`'s levels say: its cells, every level above its groups, then its groups. */
const shapeOf = (tree: PlacementTree) => {
  const groups = tree.levels.at(-1)!
  return { cells: groups.base, groups: groups.count }
}

test('a cut reads its placement tree’s shape as one object a tree, however often it is read', () => {
  const tree = placementTreeShape({ members: 200, worlds: 200 }, 0)!
  const packed: Packed = { placementTree: tree }
  const { cutTables } = readersOf(stubOf(packed))
  const first = cutTables()!.descent.tree
  assert.deepEqual(first, shapeOf(tree))
  assert.equal(cutTables()!.descent.tree, first, 'the next read hands the same shape')
  const other = readersOf(stubOf({ placementTree: tree }))
  assert.equal(other.cutTables()!.descent.tree, first, 'another cut over the tree too')
  // The packing takes a deeper tree: its own shape, made once in turn.
  const grown = placementTreeShape({ members: 5000, worlds: 5000 }, 0)!
  packed.placementTree = grown
  const next = cutTables()!.descent.tree
  assert.deepEqual(next, shapeOf(grown))
  assert.notDeepEqual(next, first)
  assert.equal(cutTables()!.descent.tree, next)
  packed.placementTree = undefined
  assert.equal(cutTables()!.descent.tree, undefined, 'no tree, no shape')
  assert.equal(readersOf(stubOf(packed), false).cutTables(), undefined, 'a cut released')
})

test('a reading is one object while its tables hold, a new one from the read after any moved', () => {
  const packed: Packed = {}
  const stub = stubOf(packed)
  const { cutTables } = readersOf(stub)
  const first = cutTables()!
  assert.equal(cutTables(), first, 'nothing moved: the same reading')
  assert.equal(first.descent.block.buffer, stub.uniformData.buffer, 'the main view’s block')
  const view = table(),
    cold = table(),
    links: unknown[] = [],
    caps = {}
  const tree = placementTreeShape({ members: 200, worlds: 200 }, 0)!
  const moves: [string, () => void, (t: CutTables) => unknown, unknown][] = [
    ['a view made again', () => (stub.cutTables.nodes = view), (t) => t.views.nodes, view.view],
    ['the cold words', () => (stub.cutTables.cold = cold), (t) => t.cold, cold.view],
    ['the tree woken', () => (packed.placementTree = tree), (t) => t.treeRoot, 0],
    ['the levels reached', () => (packed.residentLevels = () => 2), (t) => t.descent.levels, 2],
    ['the roots filled', () => (packed.live = { worlds: 7, pages: 640 }), (t) => t.placements, 7],
    ['an append’s links', () => (stub.packed.cutLinks = links), (t) => t.cutLinks, links],
    ['the list grown', () => (stub.listCap = 9), (t) => t.descent.listCap, 9],
    ['the caps held anew', () => (stub.listCaps = caps), (t) => t.descent.caps, caps],
  ]
  let last = first
  for (const [what, move, field, value] of moves) {
    const before = field(last)
    move()
    const next = cutTables()!
    assert.notEqual(next, last, what)
    assert.equal(field(next), value, what)
    assert.equal(field(last), before, `${what}: the reading handed out keeps what it read`)
    assert.equal(cutTables(), next, `${what}: then held`)
    last = next
  }
  assert.equal(first.treeRoot, NO_INDEX, 'the first reading still has no tree')
})
