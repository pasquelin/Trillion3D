// The tree an open lays out in its room sleeps until the placements ask it (`treeAsked`): a world
// that a growth would hold without a tree holds none, whatever room its cut keeps, and the append
// that brings the placements a growth would lay a tree out for wakes it in place — the packing
// then reads as one made over every root with that tree seated, at that capacity: the same tables,
// the same tree, its members' levels below it, the levels its cut dispatches counted below it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { packDagSelection } from './pack.ts'
import { appendDagRoots } from './packAppend.ts'
import { TABLES } from './packAppend.fixture.ts'
import { openCapacity } from './packCapacity.ts'
import { memberShift, type PlacementTree } from '../placement/placementTree.ts'
import { mirroredWords } from '../../cut/adoption/denseKeys.ts'
import { scenePages, sceneRoots } from '../cut/cutFrontierScene.fixture.ts'
import { createDagReadiness } from '../readiness.ts'

/** `count` placements of one pyramid along x. */
const placements = (count: number) =>
  sceneRoots(
    scenePages(64, 3),
    Array.from({ length: count }, (_, k) => new Matrix4().makeTranslation(k * 3, 0, 0)),
  )

/** `tree`'s words, its members drawn whatever the view as the list it sends. */
const treeWords = (tree: PlacementTree | undefined) =>
  tree && { ...tree, always: [...mirroredWords(tree.always).subarray(0, tree.always.set.count)] }

/** The tables, the counts and the trees of `packed`, as a packing is compared by. */
function shapeOf(packed: ReturnType<typeof packDagSelection>) {
  const { entryCount, nodeCount, worldCount, pageCount, live } = packed
  return {
    ...Object.fromEntries(TABLES.map((table) => [table, packed[table]])),
    ...{ entryCount, nodeCount, worldCount, pageCount, live },
    ...{ seated: treeWords(packed.placementTree), asleep: treeWords(packed.roomTree) },
  }
}

test('a tree laid out in an open’s room sleeps while the placements a growth would hold ask none', () => {
  const roots = placements(33),
    capacity = openCapacity(roots.slice(0, 32)),
    grown = packDagSelection(roots.slice(0, 32), capacity)
  assert.ok(grown.roomTree && !grown.placementTree, 'laid out, asleep')
  // 32 to 33: a growth would lay out 64 slots, one group's.
  const added = appendDagRoots(grown, roots.slice(32))
  assert.equal(added?.woke, false)
  assert.ok(grown.roomTree && !grown.placementTree, 'still asleep')
  assert.deepEqual(shapeOf(grown), shapeOf(packDagSelection(roots, { ...capacity, held: 32 })))
})

test('the append whose placements ask the tree wakes it in place, as a packing with it seated', () => {
  const roots = placements(42),
    capacity = openCapacity(roots.slice(0, 40)),
    grown = packDagSelection(roots.slice(0, 40), capacity)
  const added = appendDagRoots(grown, roots.slice(40))
  assert.equal(added?.woke, true, '40 to 42: a growth would lay out 80 slots')
  const whole = packDagSelection(roots, { ...capacity, held: 40 })
  assert.ok(whole.placementTree, 'the packing made with them seats it')
  assert.deepEqual(shapeOf(grown), shapeOf(whole))
  // The members' levels lie below the tree's.
  assert.equal(grown.levelSizes[memberShift(grown.placementTree)], 40 + 2)
})

test('an open over placements past a group seats its tree at once', () => {
  const roots = placements(65),
    packed = packDagSelection(roots, openCapacity(roots))
  assert.ok(packed.placementTree && !packed.roomTree)
  assert.equal(packed.placementTree.count, 65)
})

test('the levels a cut dispatches count the resident pages below the tree woken over them', () => {
  const roots = placements(42),
    capacity = openCapacity(roots.slice(0, 40)),
    grown = packDagSelection(roots.slice(0, 40), capacity),
    whole = packDagSelection(roots, { ...capacity, held: 40 })
  // Every page of the 40 placements held resident, none of the two appended.
  const held = grown.live!.pages,
    resident = { length: whole.pageCount, flag: (page: number) => (page < held ? 1 : 0) }
  const readiness = createDagReadiness(grown)
  readiness.apply(resident)
  const before = grown.residentLevels!()
  appendDagRoots(grown, roots.slice(40))
  readiness.append()
  createDagReadiness(whole).apply(resident)
  assert.equal(grown.residentLevels!(), before + memberShift(grown.placementTree))
  assert.equal(grown.residentLevels!(), whole.residentLevels!())
})
