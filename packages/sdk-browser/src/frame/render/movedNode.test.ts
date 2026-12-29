// A root an instance row places is named by the mesh its row belongs to (`rootSource`), and the
// index by node that names it follows the row's owner: a row re-seated on another mesh is named by
// the new one and no longer by the old, once its owner's write is followed (`followPlacementRows`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createPlacementRows, seatSourceColumn } from '../../placement/rows/rows.ts'
import { followPlacementRows } from '../../placement/update.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { createViewHidden } from './viewHidden.ts'

import { appendRootsUnder, appendUnder, forgetEntry, type NodeIndex } from './movedNode.ts'

test('a row re-seated on another mesh is named by the new one, never the old', () => {
  const [first, second] = [new Object3D(), new Object3D()]
  const rows = createPlacementRows(1),
    owners: (Object3D | null)[] = [first]
  seatSourceColumn(rows, owners as never)
  rows.live[0] = 1
  const roots = [
    { pages: [], placement: { rows, index: 0 }, world: { elements: new Float64Array(16) } },
  ] as unknown as ClusterRoot<PageRec>[]
  // The layout that holds the roots, and their index by node.
  const layout = {
    selectionRoots: roots,
    rootIndex: { revision: 0 },
    viewHidden: createViewHidden(),
  }
  const under = (node: Object3D) => appendRootsUnder(layout, node, [], 0)
  const follow = () =>
    followPlacementRows(roots, rows, 0, 0, undefined, undefined, undefined, layout)
  follow()
  assert.equal(under(first), 1, 'the row names its owner')
  // The owner re-seats the row on another mesh and writes it: the engine follows the write.
  owners[0] = second
  follow()
  assert.equal(under(second), 1, 'the new owner names the root')
  assert.equal(under(first), 0, 'the old owner names nothing')
})

/** The layout of `nodes`' roots, in order, and what it names under a node. */
function roots(nodes: Object3D[]) {
  const selectionRoots = nodes.map((node) => ({
    pages: [{ drawSource: { node } }],
  })) as unknown as ClusterRoot<PageRec>[]
  const layout = { selectionRoots, rootIndex: { revision: 0 } }
  return { layout, under: (node: Object3D) => named(layout, node) }
}

/** The ranks `layout` names under `node`, written after a first one that stays. */
function named(layout: Parameters<typeof appendRootsUnder>[0], node: Object3D) {
  const out = [-1]
  out.length = appendRootsUnder(layout, node, out, 1)
  return out.slice(1)
}

test('a node names its own entries in rank order, its subtree in the walk of the tree', () => {
  const [top, child, other] = [new Object3D(), new Object3D(), new Object3D()]
  top.add(child)
  const { under } = roots([child, other, top, child, top, child])
  assert.deepEqual(under(child), [0, 3, 5])
  assert.deepEqual(under(top), [2, 4, 0, 3, 5])
  assert.deepEqual(under(other), [1])
})

test('an index stands until the list grows or the revision moves, each rebuild naming no old entry', () => {
  const [a, b] = [new Object3D(), new Object3D()]
  const { layout, under } = roots([a, b])
  assert.deepEqual(under(a), [0])
  const list = layout.selectionRoots as unknown as { pages: { drawSource: { node: Object3D } }[] }[]
  list[0] = { pages: [{ drawSource: { node: b } }] }
  assert.deepEqual(under(a), [0], 'nothing announced: the index read stands')
  layout.rootIndex.revision++
  assert.deepEqual(under(a), [], 'its slot holds nothing once rebuilt')
  assert.deepEqual(under(b), [0, 1])
  list.push({ pages: [{ drawSource: { node: a } }] })
  assert.deepEqual(under(a), [2])
  list.length = 2
  assert.deepEqual(under(a), [], 'a list that shrank names none past its end')
})

test('a slot taken by another node names the later of the two, a node destroyed none', () => {
  const gone = new Object3D()
  gone.destroy()
  const taker = new Object3D()
  assert.equal(taker.index, gone.index)
  const late = roots([taker, gone, taker])
  assert.deepEqual(late.under(taker), [2], 'the last run of one node holds the slot')
  const dead = roots([taker, gone])
  assert.deepEqual(dead.under(gone), [], 'read under a slot alive, it names none of a dead node')
  assert.deepEqual(dead.under(taker), [])
})

test('a source that throws leaves the index it found', () => {
  const [a, b] = [new Object3D(), new Object3D()]
  const list: { node?: Object3D; bad?: boolean }[] = [{ node: a }, { node: b }]
  const index = { revision: 0 }
  const under = (node: Object3D) =>
    appendUnder(
      list,
      (entry) => {
        if (entry.bad) throw new Error('source')
        return entry.node
      },
      node,
      [],
      0,
      index,
    )
  assert.equal(under(a), 1)
  list.push({ bad: true })
  assert.throws(() => under(a), /source/)
  list.length = 2
  list[0] = { node: b }
  assert.equal(under(a), 1, 'its first length again: the index it held answers')
})

test('a node made since the index was built, past its table, names none', () => {
  const top = new Object3D()
  const { under } = roots([top])
  assert.deepEqual(under(top), [0])
  for (let i = 0; i < 64; i++) top.add(new Object3D())
  assert.deepEqual(under(top), [0])
})

test('a rebuild keeps no node of the list before it', () => {
  const [a, b, c] = [new Object3D(), new Object3D(), new Object3D()]
  const list: { node: Object3D }[] = [{ node: a }, { node: b }, { node: c }]
  const index: NodeIndex = { revision: 0 }
  const read = () => appendUnder(list, (entry) => entry.node, a, [], 0, index)
  read()
  list.length = 1
  read()
  list[0] = { node: b }
  index.revision++
  read()
  assert.deepEqual(
    index.held!.nodes.filter(Boolean).map((node) => node === b),
    [true],
    'nor the slots it wrote',
  )
  assert.equal(read(), 0, 'the slot of the node it left names nothing')
})

test('the entries a list gains are read behind the others’, as a rebuild would link them', () => {
  const made = Array.from({ length: 6 }, () => new Object3D()),
    [a, b, c] = made
  a.add(b)
  const list = Array.from({ length: 400 }, (_, k) => ({
    node: k % 7 ? made[(k * k) % 5] : undefined,
  }))
  const index: NodeIndex = { revision: 0 }
  let read = 0
  const sourceOf = (entry: { node?: Object3D }) => (read++, entry.node)
  const under = (node: Object3D, of: NodeIndex) => {
    const out: number[] = []
    appendUnder(list, sourceOf, node, out, 0, of)
    return out
  }
  under(a, index)
  read = 0
  for (const node of [b, a, c, b, undefined, made[5], b]) {
    list.push({ node })
    under(a, index)
  }
  assert.equal(read, 7, 'none of the others read')
  list.push({ node: a }, { node: made[5] }, { node: a })
  for (const node of made) assert.deepEqual(under(node, index), under(node, { revision: 0 }))
})

test('an entry forgotten leaves its node’s list wherever it stood in it, the others in order, its source let go', () => {
  const node = new Object3D(),
    list = Array.from({ length: 5 }, () => ({ node }))
  const index: NodeIndex = { revision: 0 }
  const under = () => {
    const out: number[] = []
    appendUnder(list, (entry) => entry.node, node, out, 0, index)
    return out
  }
  under()
  for (const [gone, left] of [
    [2, [0, 1, 3, 4]],
    [0, [1, 3, 4]],
    [4, [1, 3]],
    [4, [1, 3]],
  ] as const) {
    forgetEntry(index, gone)
    assert.deepEqual(under(), left)
    assert.equal(index.held!.nodes[gone], undefined)
  }
})
