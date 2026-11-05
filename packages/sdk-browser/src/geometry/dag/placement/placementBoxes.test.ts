import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { packDagSelection } from '../pack/pack.ts'
import { createPlacementBoxes } from './placementBoxes.ts'
import { placementField } from './placementTree.fixture.ts'

/** Eighty-one placements of a unit box, three metres apart on x and z. */
function field() {
  const roots = placementField(9, 3)
  roots.forEach((root) => (root.localBox = new Float64Array([0, 0, 0, 1, 1, 1])))
  const packed = packDagSelection(roots)
  const boxes = createPlacementBoxes(packed, packed.worldCount, () => packed.worldSources.length)
  return { roots, packed, boxes }
}

test('the placements’ boxes are their local box through their world, their extent the union of them', () => {
  const { boxes } = field()
  const first = boxes.boxes()
  assert.equal(first.placements, 81)
  assert.equal(first.moved.count > 0, true, 'every box is new at the first call')
  // The strip lies along x from 0 and along -z from 0, three metres a placement, eight steps each way.
  assert.deepEqual(boxes.extent(), [0, 0, -24, 25, 1, 1])
  assert.equal(boxes.boxes().moved.count, 0, 'nothing marked, nothing moved')
})

test('a placement that moves moves its box and its run, and the extent grows with it; one that stays in its box moves none', () => {
  const { roots, boxes } = field()
  boxes.boxes()
  ;(roots[80].world.elements as number[])[12] += 10
  boxes.mark(80)
  const moved = boxes.boxes()
  assert.deepEqual(Array.from(moved.moved.pairs).slice(0, 2 * moved.moved.count), [80, 80])
  assert.equal(boxes.extent()[3], 35)
  boxes.mark(80)
  assert.equal(boxes.boxes().moved.count, 0, 'the world did not change the box')
})

test('a parked placement holds no box, and none is counted for a root with no local box', () => {
  const { roots, packed, boxes } = field()
  boxes.boxes()
  packed.rootNodes[0] = NO_INDEX
  boxes.mark(0)
  assert.equal(boxes.boxes().placements, 80)
  roots[1].localBox = undefined
  boxes.mark(1)
  const after = boxes.boxes()
  assert.equal(after.placements, 79)
  assert.deepEqual(
    boxes.extent().slice(0, 3),
    [0, 0, -24],
    'the extent is found again over the boxes that are left',
  )
})

test('a box that changes in its last bound alone moved', () => {
  const { roots, boxes } = field()
  boxes.boxes()
  roots[4].localBox = new Float64Array([0, 0, 0, 1, 1, 2])
  boxes.mark(4)
  const moved = boxes.boxes()
  assert.deepEqual(Array.from(moved.moved.pairs).slice(0, 2 * moved.moved.count), [4, 4])
})

test('the extent is found when asked: a move of its edge leaves it to the question', (t) => {
  const { roots, boxes } = field()
  boxes.boxes()
  assert.equal(boxes.extent()[3], 25)
  const min = t.mock.method(Math, 'min')
  // The placement at the strip's far end holds the upper x edge with no other at its z.
  ;(roots[80].world.elements as number[])[12] += 10
  boxes.mark(80)
  boxes.boxes()
  assert.equal(min.mock.callCount() < 80, true, 'its box alone: no walk of the 81 placements')
  assert.equal(boxes.extent()[3], 35, 'found when asked')
  assert.equal(min.mock.callCount() > 200, true, 'where they are walked')
  ;(roots[80].world.elements as number[])[12] -= 10
  boxes.mark(80)
  boxes.boxes()
  assert.equal(boxes.extent()[3], 25, 'the edge falls back to where it was')
})

test('a parked placement leaves the extent to the question too: the empty box is not a NaN one', (t) => {
  const { roots, packed, boxes } = field()
  boxes.boxes()
  boxes.extent()
  packed.rootNodes[3] = NO_INDEX
  boxes.mark(3)
  boxes.boxes()
  const min = t.mock.method(Math, 'min')
  ;(roots[80].world.elements as number[])[12] -= 10
  boxes.mark(80)
  boxes.boxes()
  assert.equal(min.mock.callCount() < 80, true, 'its box alone: no walk of the 80 placements')
  assert.equal(boxes.extent()[3], 25)
})

for (const axis of [0, 1, 2])
  test(`a NaN world on axis ${axis} sticks to the extent until a box on an edge moves, asked or not, as when each call fitted`, () => {
    // Off every edge of the extent, its y within the others' too: its moves touch no edge.
    const inner = 40
    const { roots, boxes } = field()
    roots[inner].localBox = new Float64Array([0.25, 0.25, 0.25, 0.75, 0.75, 0.75])
    boxes.mark(inner)
    boxes.boxes()
    boxes.extent()
    // An edge moved, nobody asks: the extent stands stale when the NaN comes.
    ;(roots[80].world.elements as number[])[12] += 10
    boxes.mark(80)
    boxes.boxes()
    const elements = roots[inner].world.elements as number[]
    const held = elements[12 + axis]
    elements[12 + axis] = NaN
    boxes.mark(inner)
    boxes.boxes()
    elements[12 + axis] = held
    boxes.mark(inner)
    boxes.boxes()
    const healed = boxes.extent()
    assert.equal(Number.isNaN(healed[axis]), true, 'the NaN it held')
    assert.equal(Number.isNaN(healed[3 + axis]), true)
    assert.equal(Number.isNaN(healed[(axis + 1) % 3]), false, 'the other axes as they stand')
    // A box on an edge moves: the extent is found again over the boxes as they are.
    ;(roots[80].world.elements as number[])[14] -= 1
    boxes.mark(80)
    boxes.boxes()
    const found = boxes.extent()
    assert.equal(found[3], 35)
    assert.equal(found[0], 0)
  })
