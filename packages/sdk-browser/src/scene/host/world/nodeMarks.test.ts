// A batch of moved nodes held by slot answers as a Set of them does: the walk's order is what the
// rows, the roots and the models a frame writes follow (`poses.ts`, `movedBatch.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, type Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { NodeMarks } from './nodeMarks.ts'
import { sameNodes } from './sameNodes.fixture.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

/** A node destroyed and the next node made, which takes its slot. */
function sharedSlot() {
  const gone = new Group()
  gone.destroy()
  const taker = new Group()
  assert.equal(taker.index, gone.index, 'the slot is reused')
  return { gone, taker }
}

test('each node is held once, in the order first added, and add says whether it was new', () => {
  const [a, b, c] = [new Group(), new Group(), new Group()]
  const marks = new NodeMarks()
  assert.deepEqual(
    [c, a, c, b, a].map((node) => marks.add(node)),
    [true, true, false, true, false],
  )
  sameNodes(marks, [c, a, b])
  assert.equal(marks.count, 3)
  assert.ok(marks.has(a) && marks.has(b) && marks.has(c))
  assert.equal(marks.has(new Group()), false, 'a slot past the table is held by none')
})

test('a node added during a walk is walked, as in a Set', () => {
  const [a, b] = [new Group(), new Group()]
  const marks = new NodeMarks(),
    walked: Object3D[] = []
  marks.add(a)
  for (let k = 0; k < marks.count; k++) {
    walked.push(marks.list[k]!)
    if (marks.list[k] === a) marks.add(b)
  }
  sameNodes(walked, [a, b])
})

test('two nodes of one slot, one destroyed since it was added, are each held once', () => {
  const { gone, taker } = sharedSlot()
  const marks = new NodeMarks()
  assert.equal(marks.has(taker), false)
  assert.deepEqual(
    [gone, taker, gone, taker].map((node) => marks.add(node)),
    [true, true, false, false],
  )
  sameNodes(marks, [gone, taker])
  assert.ok(marks.has(gone) && marks.has(taker))
  marks.clear()
  assert.ok(!marks.has(gone) && !marks.has(taker), 'neither outlives the clear')
  // The order they come in decides which holds the slot, never which is found.
  marks.add(taker)
  assert.equal(marks.has(gone), false, 'nor is one found in the place the other held')
  assert.ok(marks.add(gone) && marks.has(gone))
  sameNodes(marks, [taker, gone])
})

test('emptied, it keeps no node alive and holds them again in the new order', () => {
  const [a, b] = [new Group(), new Group()]
  const marks = new NodeMarks()
  marks.add(a)
  marks.add(b)
  marks.clear()
  assert.equal(marks.count, 0)
  sameNodes(marks.list, [null, null], 'a collected node frees its slot: none is kept')
  assert.ok(!marks.has(a) && !marks.has(b))
  marks.add(b)
  marks.add(a)
  sameNodes(marks, [b, a])
  const { sharing } = marks as unknown as { sharing: Set<unknown> | null }
  assert.ok(!sharing?.size, 'each found by its slot again: a table left stale would answer slower')
})

test('seeded batches, slots reused among them, answer as a Set does', () => {
  const random = lcgRandom(5)
  const nodes: Group[] = Array.from({ length: 12 }, () => new Group())
  const marks = new NodeMarks(),
    truth = new Set<Object3D>()
  for (let step = 0; step < 4000; step++) {
    const r = random(),
      k = Math.floor(random() * nodes.length)
    if (r < 0.5) assert.equal(marks.add(nodes[k]), !truth.has(nodes[k]) && !!truth.add(nodes[k]))
    else if (r < 0.8) assert.equal(marks.has(nodes[k]), truth.has(nodes[k]))
    else if (r < 0.95) {
      // Its slot goes to the next node, the old one kept in the batch.
      if (nodes[k]._alive) nodes[k].destroy()
      nodes.push(new Group())
      if (nodes.length > 24) nodes.splice(0, 1)
    } else {
      sameNodes(marks, [...truth])
      marks.clear()
      truth.clear()
    }
    assert.equal(marks.count, truth.size)
  }
})
