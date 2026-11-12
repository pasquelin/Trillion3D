// A cut's flags lay each section out at its list's cap (`lists/cutListCaps.ts`), within what the
// packing can ever hold, never by a storage binding: the flags are one record table
// (`cut/cutTables.ts`), its sections the kernel's, word for word.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  dagFlagShape,
  flagSectionStart,
  flagShapeWords,
  instanceEntries,
  VIEWS_NODE_ROOM,
  viewsNodeBudget,
} from './flagSections.ts'
import { placementTreeShape } from './placement/placementTree.ts'

const packed = { entryCount: 1811, pageCount: 1800, worldCount: 4 }

test('the sections hold the caps within the packing: its entries, twice its pages', () => {
  // The descent array: the nodes a pass opens, beside queue 0's root slots.
  assert.deepEqual(dagFlagShape(packed), {
    queueWords: 3630,
    candCap: 3600,
    nodeBudget: 1811,
  })
  const caps = { nodes: 1000, candidates: 512, visible: 256 }
  assert.deepEqual(dagFlagShape(packed, caps), {
    queueWords: 2008,
    candCap: 512,
    nodeBudget: 1000,
  })
  // Queue 0 holds its root slots whatever the node cap.
  assert.equal(dagFlagShape({ ...packed, worldCount: 3000 }, caps).queueWords, 8000)
})

test("the sections are the kernel's: the descent array, the candidates, the held items", () => {
  const shape = { queueWords: 14, candCap: 100, nodeBudget: 7 }
  assert.equal(flagSectionStart(1, shape), 14, 'the candidates, behind the descent array')
  assert.equal(flagSectionStart(2, shape), 14 + 2 * 100, 'the held items, behind them')
  // Seven held items of three words each close the flags.
  assert.equal(flagShapeWords(shape), 14 + 2 * 100 + 7 * 3)
})

test('a descent over views has what they can open, within its room, and what it must hold at least', () => {
  assert.equal(viewsNodeBudget(28, 4, 1 << 21), 28)
  // Past the room, what is held at least: a pass's nodes a light, or what its peak asked.
  assert.equal(viewsNodeBudget(2_400_000, 120_000, 1 << 21), 120_000)
  assert.equal(viewsNodeBudget(400_000, 20_000, 1 << 21), VIEWS_NODE_ROOM)
  // The cap holds what is asked, not what the budget held before, and a descent has room for one node.
  assert.equal(viewsNodeBudget(2800, 400, 1024), 1024)
  assert.equal(viewsNodeBudget(2800, 3000, 1024), 3000)
  assert.equal(viewsNodeBudget(0, 0, 1024), 1)
  assert.equal(viewsNodeBudget(28, 0, 0), 1)
})

test('the entries a tree adds and the sections’ starts are the sums of their parts, read again alike', () => {
  const tree = placementTreeShape({ members: 5000, worlds: 5000 }, 0)!
  const levels = tree.levels.map(({ count }) => count)
  assert.deepEqual(levels, [1, 2, 79])
  // Seated: queue 0's top and members drawn always, every cell and group, every member's slot.
  assert.equal(instanceEntries({ placementTree: tree, worldCount: 5000 }), 1 + 82 + 5000)
  // Asleep in the room: queue 0 laid out for its top and every placement besides.
  assert.equal(instanceEntries({ roomTree: tree, worldCount: 5000 }), 1 + 5000 + 82 + 5000)
  const shape = { queueWords: 14, candCap: 100, nodeBudget: 7 }
  for (let frame = 0; frame < 3; frame++) {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((s) => flagSectionStart(s, shape)),
      [0, 14, 214, 235, 235],
      'a section past the last starts where the flags end',
    )
  }
})
