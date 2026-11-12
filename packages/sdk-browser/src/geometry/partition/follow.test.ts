// A cooked open-world cell's node casts as its host mesh says. Its rows carry the value
// (`PlacementRows.casting`), which leaves the row out of every light cut (`placement/update.test.ts`);
// a `castShadow` changed after the cell was placed rewrites them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { between, io, noBudget, opened, sizedWhole, world } from './cells.fixture.ts'
import { createPlacementWrites, type CellFrame, type Placement } from './follow.ts'
import { createTouchedRows, placedMesh, type RowLink } from './rows.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { holdPrimitiveGroup, SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import { CASTING_CASES, castingTitleSuffix } from '../../visibility/shader/castingCases.fixture.ts'

/** Two boxes: the host meshes of the cells' two primitives. */
const twoBoxes = () => [0, 1].map(() => object.mesh(geometry.box(1, 1, 1)))

/** How the first three rows of each primitive cast (`PlacementRows.casting`). */
const castingOf = (links: readonly RowLink[]) =>
  links.map((link) => [...link.placements!.casting.subarray(0, 3)])

for (const { flag, on, bit, grouped } of CASTING_CASES)
  test(`a cell's rows cast as their host mesh says, and follow its ${flag} once changed${castingTitleSuffix(grouped)}`, async () => {
    const [plain, set] = twoBoxes()
    if (grouped) {
      const model = object.group()
      holdPrimitiveGroup(model)
      model.add(plain, set)
    }
    set[flag] = on
    const { cells, links, bytes } = await sizedWhole(world(0, null, [plain, set]), between)
    assert.deepEqual(castingOf(links), [
      [0, 0, 0],
      [bit, bit, bit],
    ])
    const { port, updates } = io(bytes)
    cells.frame(between, port, noBudget)
    assert.equal(updates.length, 0, 'a still flag writes no row')
    ;[plain[flag], set[flag]] = [on, !on]
    cells.frame(between, port, noBudget)
    assert.deepEqual(castingOf(links), [
      [bit, bit, bit],
      [0, 0, 0],
    ])
    assert.deepEqual(
      updates.map(([rows, from, to]) => [links.findIndex((l) => l.placements === rows), from, to]),
      [
        [0, 0, 2],
        [1, 0, 2],
      ],
      'both primitives rewrite their rows, sent before the frame',
    )
  })

test('the frame that opens the parents’ slots rewrites the rows of a host mesh whose castShadow changed', async () => {
  const [plain, set] = twoBoxes()
  // Placed before any composition: the session's first frame opens a slot a parent.
  const { cells, links, bytes } = await sizedWhole(world(0, null, [plain, set]), between)
  set.castShadow = false
  cells.frame(between, io(bytes).port, noBudget)
  assert.deepEqual(
    castingOf(links),
    [
      [0, 0, 0],
      [SHADOWLESS_ROOT, SHADOWLESS_ROOT, SHADOWLESS_ROOT],
    ],
    'the second primitive’s rows written shadowless in the frame that made the slots',
  )
})

test('the rows under a core parent follow its world on the GPU: the first rows are written and linked whole, each frame sends each parent its world alone, never a row', async () => {
  const { cells, bytes, core } = world(0, null)
  cells.pose(() => frame)
  const frame = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  await opened(cells, bytes, false, between)
  const calls: { parent: object; links: number; whole: boolean; world: number[] }[] = []
  const { port, updates } = io(bytes)
  port.compose = (parent, world, given, whole) =>
    void calls.push({ parent, links: given.length, whole, world: Array.from(world) })
  cells.frame(between, port, noBudget)
  assert.deepEqual(
    calls.map(({ links: count, whole }) => [count, whole]).sort(),
    [
      [2, true],
      [4, true],
    ],
    'the rows of each parent, linked whole, at the session’s first frame',
  )
  assert.equal(new Set(calls.map(({ parent }) => parent)).size, 2, 'a slot a parent')
  const first = calls.length,
    sent = updates.length
  frame[12] = 40
  cells.frame(between, port, noBudget)
  assert.deepEqual(
    calls.slice(first).map(({ links: count, whole, world }) => [count, whole, world[12]]),
    [
      [0, false, 40],
      [0, false, 40],
    ],
    'the frame moved: each parent’s world, no row',
  )
  assert.equal(updates.length, sent, 'no row written')
  core.position.set(0, 20, 0)
  const moved = calls.length
  cells.frame(between, port, noBudget)
  assert.equal(calls.length, moved + 2, 'each parent sent its world: the composition decides')
  assert.equal(updates.length, sent, 'no row written')
  assert.deepEqual(
    calls
      .slice(moved)
      .map(({ links: count, world }) => [count, world[13]])
      .sort(),
    [
      [0, 0],
      [0, 20],
    ],
    'the core parent at its new world, in the frame',
  )
})

test('a placement that poses a core parent of its own moves the rows under it, the graph left', async () => {
  const { cells, bytes, core } = world(0, null)
  const frame = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const posed: { core?: Float64Array } = {}
  // The model's placement poses the core node (`placementPose.ts`): its world in the scene's frame.
  cells.pose(
    () => frame,
    0,
    (parent) => (parent === core ? posed.core : undefined),
  )
  await opened(cells, bytes, false, between)
  const calls: number[][] = []
  const { port } = io(bytes)
  port.compose = (_parent, world) => void calls.push(Array.from(world))
  cells.frame(between, port, noBudget)
  const heights = (from: number) =>
    calls
      .slice(from)
      .map((world) => world[13])
      .sort()
  assert.deepEqual(heights(0), [0, 10], 'the root, the core node where its file put it')
  const sent = calls.length
  posed.core = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 30, 0, 1])
  cells.frame(between, port, noBudget)
  assert.deepEqual(heights(sent), [0, 30], 'the core node where the placement poses it')
  assert.equal(core.position.y, 10, 'the graph’s node left as its file put it')
})

test('a row drawn from a placement’s own object of a streamed mesh is hidden as that mesh is', () => {
  const [host, streamed] = [0, 1].map(() => object.mesh(geometry.box(1, 1, 1)))
  // The placement's object of the streamed node's mesh (`CellFrame.objects`), and back.
  const own = object.mesh(geometry.box(1, 1, 1))
  const frame: CellFrame = {
    hides: new Set<Object3D>([streamed]),
    objects: { object: () => own, mesh: (drawn) => (drawn === own ? streamed : drawn) },
  }
  const writes = createPlacementWrites(createTouchedRows(), frame, () => [])
  const mesh = placedMesh([{}], [host], [[own]])
  writes.write({ mesh, row: 0, parent: object.group(), local: new Float64Array(16) })
  assert.equal(mesh.links[0].placements!.live[0], 0, 'its mesh hidden in that placement: parked')
  frame.hides = new Set()
  writes.follow([mesh])
  writes.write({ mesh, row: 0, parent: object.group(), local: new Float64Array(16) })
  assert.equal(mesh.links[0].placements!.live[0], 1, 'shown again: drawn')
})

test('a core parent the composition refuses a slot while its kernels compile has its rows written at its world times their local, each frame, until a frame makes its slot', () => {
  const outer = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  let compiled = false
  const slots: object[] = []
  // The session's composition, which takes a parent's first links once its kernels landed.
  const compose = (slot: object, _world: ArrayLike<number>, links: readonly unknown[]) => {
    if (!links.length) return true
    if (!compiled) return false
    slots.push(slot)
    return true
  }
  const frame: CellFrame = { world: () => outer, compose }
  const at: Placement = {
    mesh: placedMesh([{}], [object.mesh(geometry.box(1, 1, 1))]),
    row: 0,
    parent: object.group(),
    local: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1]),
  }
  const writes = createPlacementWrites(createTouchedRows(), frame, () => [[at]])
  frame.composed = writes.composed(compose)
  const x = () => at.mesh.links[0].placements!.matrices[12]
  writes.write(at)
  writes.settle([at.parent])
  assert.equal(x(), 2, 'refused: the row at its parent’s world times its local')
  outer[12] = 40
  writes.follow([])
  assert.equal(x(), 42, 'still refused: written again where the frame moved it')
  compiled = true
  writes.follow([])
  assert.equal(slots.length, 1, 'its slot made once they landed')
  outer[12] = 80
  writes.follow([])
  assert.equal(x(), 42, 'composed: its world sent alone, no row written')
})

test('a refused core parent whose rows all left, then given a cell, has that cell’s rows written at its world times their local until a frame makes its slot with them', () => {
  const outer = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 40, 0, 0, 1])
  let compiled = false
  const taken: number[] = []
  // The session's composition: a parent holding no row takes nothing, its first links are taken
  // once its kernels landed.
  const compose = (_slot: object, _world: ArrayLike<number>, links: readonly unknown[]) => {
    if (!links.length) return true
    if (!compiled) return false
    taken.push(links.length)
    return true
  }
  const frame: CellFrame = { world: () => outer, compose }
  const parent = object.group()
  const placement = (x: number): Placement => ({
    mesh: placedMesh([{}], [object.mesh(geometry.box(1, 1, 1))]),
    row: 0,
    parent,
    local: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]),
  })
  const held: Placement[][] = []
  const writes = createPlacementWrites(createTouchedRows(), frame, () => held)
  frame.composed = writes.composed(compose)
  const [left, came] = [placement(2), placement(3)]
  held.push([left])
  writes.write(left)
  writes.settle([parent])
  // Its cell leaves: the next frame makes a slot of no row for the parent still in use.
  held.length = 0
  writes.follow([])
  held.push([came])
  writes.write(came)
  writes.settle([parent])
  const x = came.mesh.links[0].placements!.matrices[12]
  assert.equal(x, 43, 'refused: the new row at its parent’s world times its local')
  compiled = true
  writes.follow([])
  assert.deepEqual(taken, [1], 'its slot made with the new row once the kernels landed')
})

test('a frame move reaches every slot even when a row is linked before the next follow', () => {
  const host = object.mesh(geometry.box(1, 1, 1))
  const outer = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const sent = new Map<object, number[]>()
  const frame: CellFrame = {
    world: () => outer,
    compose: (parent, world) => void sent.set(parent, Array.from(world)),
  }
  const [a, b] = [object.group(), object.group()]
  const placement = (parent: Object3D): Placement => ({
    mesh: placedMesh([{}], [host]),
    row: 0,
    parent,
    local: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  })
  const held = [[placement(a)], [placement(b)]]
  const writes = createPlacementWrites(createTouchedRows(), frame, () => held)
  // Lent with its composition, as a partition's frame lends it (`cells.ts`, `lend`).
  frame.composed = writes.composed(frame.compose!)
  for (const [at] of held) {
    writes.write(at)
    writes.settle([at.parent])
  }
  writes.follow([])
  const slots = [...sent.keys()]
  assert.equal(slots.length, 2, 'a slot a parent')
  // The frame moves, and a row of `a` is linked before the next follow reads the frame.
  outer[12] = 40
  const added = placement(a)
  held.push([added])
  writes.write(added)
  writes.settle([a])
  sent.clear()
  writes.follow([])
  assert.deepEqual(
    slots.map((slot) => sent.get(slot)?.[12]),
    [40, 40],
    'both parents take the frame’s move, the one not linked again too',
  )
})
