// An instanced mesh drawn by the world: its own batch, one row per placement in their order, each
// the mesh's world times its matrix, drawn while among its count; a write of some placements sends
// their rows alone, a write of the mesh all of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldBatches, type Seat } from './batches.ts'
import { seatRootParent } from '../../placement/rows/rows.ts'
import { cutOf, entry, wear } from './batches.fixture.ts'
import { createWorldRanks } from './ranks.ts'
import { createWorldPoses } from './poses/poses.ts'
import { noModels } from './models/models.fixture.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'
import type { PoseComposer } from './poses/poseState.ts'

const cut = cutOf('box')
const instanced = (capacity: number) => object.instanced(geometry.box(1, 1, 1), undefined, capacity)

/** A world's batches with `meshes` seated, the session opened on them. */
function opened(...meshes: Mesh[]) {
  const parked: number[] = []
  const touched = (_: unknown, from: number, to: number) => {
    for (let row = from; row <= to; row++) parked.push(row)
  }
  const batches = createWorldBatches(touched, wear, createWorldRanks())
  for (const mesh of meshes) batches.seat(mesh, cut, entry)
  batches.reopen()
  return { batches, parked }
}

test('an instanced mesh holds a batch of its own, one row per placement from the first', () => {
  const trees = instanced(5),
    rocks = instanced(3),
    lone = object.mesh(geometry.box(1, 1, 1))
  const { batches, parked } = opened(trees, rocks, lone)
  const seat = (mesh: Mesh) => batches.seats.get(mesh)!
  assert.notEqual(seat(trees).batch, seat(rocks).batch, 'never another instanced mesh’s')
  assert.notEqual(seat(trees).batch, seat(lone).batch, 'nor a mesh’s of the same shape')
  assert.equal(seat(trees).row, 0)
  assert.deepEqual(seat(trees).batch.owners.slice(0, 5), Array(5).fill(trees))
  assert.ok(seat(trees).batch.rows!.capacity >= 5)
  assert.ok(
    seat(trees).batch.free.every((row) => row >= 5),
    'no row it holds is free',
  )
  // Gone from the scene, its every row is parked, none named under a group, none free.
  const { batch } = seat(trees),
    rows = batch.rows!
  rows.live.fill(1, 0, 5)
  seatRootParent(rows, 4, { error: 1, sphere: [1, 2, 3, 4] })
  parked.length = 0
  batches.unseat(trees)
  assert.deepEqual(parked.sort(), [0, 1, 2, 3, 4])
  assert.ok(seat(rocks).row === 0 && !batches.seats.has(trees))
  assert.deepEqual([...rows.live.subarray(0, 5)], [0, 0, 0, 0, 0])
  assert.deepEqual(batch.owners.slice(0, 5), Array(5).fill(null))
  assert.ok(rows.rootParent!.every((word) => word === 0))
  assert.equal(batch.free.length, 0, 'taken again whole')
  // Back in the scene, it takes them again from the first, every one named.
  parked.length = 0
  batches.seat(trees, cut, entry)
  assert.equal(seat(trees).row, 0)
  assert.deepEqual(parked.sort(), [0, 1, 2, 3, 4])
})

/** An instanced mesh of four placements, moved, each placement a step along x, seated. */
function placedTrees() {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 4)
  for (let at = 0; at < 4; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  trees.position.set(0, 10, 0)
  trees.scale.setScalar(2)
  trees.updateWorldMatrix(true, false)
  const { batches } = opened(trees)
  return { trees, seat: batches.seats.get(trees)!, seats: batches.seats }
}

/** Where row `row` of `seat` stands, and whether it is drawn. */
const rowOf = (seat: Seat, row: number) => {
  const { matrices, live } = seat.batch.rows!
  return [matrices[row * 16 + 12], matrices[row * 16 + 13], live[row]]
}

test('each row is the mesh’s world times its placement, drawn while among the count', () => {
  const { trees, seat } = placedTrees()
  trees.count = 3
  const poses = createWorldPoses()
  poses.writeSeat(trees, seat, true)
  assert.deepEqual(
    [0, 1, 2, 3].map((row) => rowOf(seat, row)),
    [
      [0, 10, 1],
      [2, 10, 1],
      [4, 10, 1],
      [6, 10, 0],
    ],
    'each step twice as long: the placement in the mesh’s frame',
  )
  poses.writeSeat(trees, seat, false)
  assert.deepEqual(rowOf(seat, 0), [0, 10, 0], 'hidden, none drawn')
})

test('placements written send their rows alone; the mesh written whole sends them all', () => {
  const { trees, seat, seats } = placedTrees()
  const poses = createWorldPoses(),
    scene = object.group().add(trees)
  const sent: number[][] = []
  const frame = () =>
    poses.apply(
      scene,
      seats,
      noModels(),
      eachRun((_, f, t) => void sent.push([f, t])),
    )
  poses.instances(trees, 2, 2)
  poses.instances(trees, 0, 1)
  for (const at of [0, 1]) trees.setMatrixAt(at, new Matrix4().makeTranslation(7, 0, 0))
  assert.ok(poses.pending)
  frame()
  assert.deepEqual(sent, [[0, 2]], 'runs that touch, one, whatever their order')
  assert.deepEqual([rowOf(seat, 0)[0], rowOf(seat, 1)[0]], [14, 14], 'rewritten from its matrix')
  // What a frame wrote is not written at the next.
  sent.length = 0
  poses.instances(trees, 3, 3)
  frame()
  assert.deepEqual(sent, [[3, 3]])
  // Moved as a whole: every row written, the runs it holds folded in.
  sent.length = 0
  poses.instances(trees, 3, 3)
  poses.writeSeat(trees, seat, true)
  frame()
  assert.deepEqual(sent, [[0, seat.batch.rows!.capacity - 1]])
  assert.equal(poses.pending, false)
  sent.length = 0
  poses.instances(trees, 1, 1)
  frame()
  assert.deepEqual(sent, [[1, 1]], 'the runs the whole write folded in are gone')
  // Out of the scene, its rows stand as they were till its world lets them go (`leaving.ts`).
  sent.length = 0
  scene.remove(trees)
  poses.instances(trees, 1, 1)
  frame()
  assert.deepEqual([sent, rowOf(seat, 1)[2], poses.pending], [[], 1, false])
})

test('composed, its placements follow its world: a move sends one matrix, a write its placements alone', () => {
  const { trees, seat, seats } = placedTrees()
  const scene = object.group(),
    parent = object.group()
  scene.add(parent)
  parent.add(trees)
  const linked: { node: unknown; links: number; whole: boolean; x?: number }[] = []
  const composer: PoseComposer = {
    key: scene,
    epoch: 0,
    link: (node, _, links, whole) =>
      void linked.push({ node, links: links.length, whole, x: links[0]?.local[12] }),
  }
  /** What the composer was told this frame, read anew by each assertion. */
  const calls = () => linked
  const poses = createWorldPoses()
  const sent: number[][] = []
  const frame = () => {
    linked.length = sent.length = 0
    poses.apply(
      scene,
      seats,
      noModels(),
      eachRun((_, f, t) => void sent.push([f, t])),
      composer,
    )
  }
  poses.moved(parent)
  frame()
  assert.deepEqual(
    linked,
    [{ node: trees, links: 4, whole: true, x: 0 }],
    'its own, never its parent',
  )
  assert.deepEqual(sent, [[0, seat.batch.rows!.capacity - 1]], 'written whole first')
  // Moved: its world alone, no row written.
  const before = seat.batch.rows!.matrices.slice()
  trees.position.x = 3
  poses.moved(trees)
  frame()
  assert.deepEqual(calls(), [{ node: trees, links: 0, whole: false, x: undefined }])
  assert.deepEqual(sent, [])
  assert.deepEqual(seat.batch.rows!.matrices, before)
  // A placement written: its row and its new matrix alone.
  trees.setMatrixAt(2, new Matrix4().makeTranslation(5, 0, 0))
  poses.instances(trees, 2, 2)
  frame()
  assert.deepEqual(calls(), [{ node: trees, links: 1, whole: false, x: 5 }])
  assert.deepEqual(sent, [[2, 2]])
  // Moved and a placement written in one frame: its world, then that placement.
  trees.setMatrixAt(1, new Matrix4().makeTranslation(6, 0, 0))
  poses.instances(trees, 1, 1)
  trees.position.x = 4
  poses.moved(trees)
  frame()
  assert.deepEqual(calls(), [
    { node: trees, links: 0, whole: false, x: undefined },
    { node: trees, links: 1, whole: false, x: 6 },
  ])
  assert.deepEqual(sent, [[1, 1]])
  // Placements apart: their rows alone, their matrices in one call.
  poses.instances(trees, 0, 0)
  poses.instances(trees, 3, 3)
  frame()
  assert.deepEqual(calls(), [{ node: trees, links: 2, whole: false, x: 0 }])
  assert.deepEqual(sent, [
    [0, 0],
    [3, 3],
  ])
  // Every placement written at once: linked whole again.
  poses.instances(trees, 0, 3)
  frame()
  assert.deepEqual(calls(), [{ node: trees, links: 4, whole: true, x: 0 }])
  // How it casts, or whether it is drawn, flipped: every row carries it, written and linked whole.
  const whole = [0, seat.batch.rows!.capacity - 1]
  trees.castShadow = false
  poses.moved(trees)
  frame()
  assert.deepEqual(calls(), [{ node: trees, links: 4, whole: true, x: 0 }])
  assert.deepEqual(sent, [whole])
  trees.visible = false
  poses.moved(trees)
  frame()
  assert.deepEqual([calls().length, calls()[0]?.whole, sent], [1, true, [whole]])
  assert.equal(seat.batch.rows!.live[0], 0, 'none drawn')
})

test('an instanced mesh the session refuses to link while its kernels compile is written whole at each move, and linked at a move after they landed', () => {
  const { trees, seat, seats } = placedTrees()
  const scene = object.group().add(trees)
  let compiled = false
  const composer: PoseComposer = { key: scene, epoch: 0, link: () => compiled }
  const poses = createWorldPoses()
  const moveTo = (x: number) => {
    trees.position.x = x
    poses.moved(trees)
    poses.apply(scene, seats, noModels(), () => {}, composer)
  }
  moveTo(1)
  moveTo(3)
  assert.deepEqual(rowOf(seat, 1), [5, 10, 1], 'refused: every row written again at its move')
  compiled = true
  moveTo(4)
  const before = seat.batch.rows!.matrices.slice()
  moveTo(5)
  assert.deepEqual(seat.batch.rows!.matrices, before, 'linked: its world alone, no row written')
})

test('an instanced mesh holding no rows yet writes and links nothing', () => {
  const trees = instanced(4)
  // Seated in a batch no session holds: it waits, its rows not made.
  const batches = createWorldBatches(() => {}, wear, createWorldRanks())
  batches.seat(trees, cut, entry)
  const scene = object.group()
  scene.add(trees)
  const linked: unknown[] = []
  const composer: PoseComposer = { key: scene, epoch: 0, link: (node) => void linked.push(node) }
  const poses = createWorldPoses()
  poses.moved(trees)
  poses.apply(scene, batches.seats, noModels(), () => {}, composer)
  // Every placement written: still nothing.
  poses.instances(trees, 0, 3)
  poses.apply(scene, batches.seats, noModels(), () => {}, composer)
  assert.equal(batches.seats.get(trees)!.row, -1)
  assert.deepEqual(linked, [])
  assert.equal(poses.pending, false)
})
