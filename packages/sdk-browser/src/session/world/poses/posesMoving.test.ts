// The rows a mesh moves to while it is drawn from another — another geometry, another material —
// are written at its pose as they are taken, hidden (`writeHidden`): the placements an instanced
// mesh wrote since the last frame stay the row it is drawn from's to take at the frame's write.
// They follow the mesh till its hand-over, hidden: written and sent with the row it is drawn from
// at each frame it moves (`writeMoves`), or, where a composition holds that row — an instanced
// mesh's own, a parent's —, linked with it, so a move sends one world for them all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, type PlacementRows } from '../../../placement/rows/rows.ts'
import type { Seat } from '../batches.ts'
import { noModels } from '../models/models.fixture.ts'
import { createWorldPoses } from './poses.ts'
import type { PoseComposer } from './poseState.ts'
import { eachRun } from './rowRuns.fixture.ts'

/** A seat on rows of its own, `count` of them, from `row`. */
const seatOn = (count: number, row = 0) =>
  ({ batch: { rows: createPlacementRows(count) }, row }) as unknown as Seat

/** Where placement `at` of `seat` stands on x, and whether it is drawn. */
const rowOf = ({ batch, row }: Seat, at = 0) => {
  const { matrices, live } = batch.rows!
  return [matrices[(row + at) * 16 + 12], live[row + at]]
}

test('the rows an instanced mesh moves to, written as they are taken, leave the placements written since the last frame to the rows it is drawn from', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 4)
  for (let at = 0; at < 4; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const scene = object.group().add(trees)
  const drawn = seatOn(4),
    next = seatOn(4)
  const poses = createWorldPoses()
  const frame = () =>
    poses.apply(scene, new Map<Mesh, Seat>([[trees, drawn]]), noModels(), () => {})
  poses.writeSeat(trees, drawn, true)
  frame()
  // A placement written, then the mesh given another batch before the frame (`contents.ts`).
  trees.setMatrixAt(3, new Matrix4().makeTranslation(9, 0, 0))
  poses.instances(trees, 3, 3)
  poses.writeHidden(trees, next)
  assert.deepEqual(rowOf(next, 3), [9, 0], 'the row it moves to at its pose, hidden')
  frame()
  assert.deepEqual(rowOf(drawn, 3), [9, 1], 'the row it is drawn from takes the placement')
  // Its count written — every placement marked —, then given another batch: the same.
  trees.count = 2
  poses.instances(trees, 0, 3)
  poses.writeHidden(trees, next)
  frame()
  assert.deepEqual(
    [rowOf(drawn, 1), rowOf(drawn, 2), rowOf(drawn, 3)],
    [
      [1, 1],
      [2, 0],
      [9, 0],
    ],
    'the rows it is drawn from past its count hidden',
  )
})

/** One call of the composer: its parent, the rows and rank of each link, whether whole. */
type Linked = { node: object; links: [PlacementRows, number][]; whole: boolean }

/**
 * `mesh`, under `root` in a scene, drawn from `drawn` while it moves to the seats `moves` holds
 * (`Holds.movesOf`, read at each write): the poses that write it, and a frame's write — under a
 * composer that notes each call (`linked`) where `composed` —, the rows of each run it sends noted.
 * `sends` and `links` say whether the last frame sent, or linked, row `at` of a seat.
 */
function moving(mesh: Mesh, drawn: Seat, moves: Seat[], composed = false, root: Object3D = mesh) {
  const scene = object.group().add(root)
  const seats = new Map<Mesh, Seat>([[mesh, drawn]])
  const poses = createWorldPoses({ movesOf: (each) => (each === mesh ? moves : []) })
  const sent: [PlacementRows, number][] = []
  const told = eachRun((rows, from, to) => {
    for (let row = from; row <= to; row++) sent.push([rows, row])
  })
  const linked: Linked[] = []
  const composer: PoseComposer = {
    key: scene,
    epoch: 0,
    link: (node, _, links, whole) =>
      void linked.push({
        node,
        links: links.map((link): [PlacementRows, number] => [link.rows, link.index]),
        whole,
      }),
  }
  const frame = () => {
    sent.length = linked.length = 0
    poses.apply(scene, seats, noModels(), told, composed ? composer : undefined)
  }
  const named = (all: readonly [PlacementRows, number][], { batch, row }: Seat, at: number) =>
    all.some(([rows, index]) => rows === batch.rows && index === row + at)
  const sends = (seat: Seat, at = 0) => named(sent, seat, at)
  const links = (seat: Seat, at = 0) => linked.some((call) => named(call.links, seat, at))
  return { poses, frame, sends, links, linked, composer }
}

test('the row a mesh moves to follows it, hidden, written and sent with the row it is drawn from at each frame it moves', () => {
  const cube = object.mesh(geometry.box(1, 1, 1))
  const drawn = seatOn(4, 1),
    next = seatOn(2, 1)
  const { poses, frame, sends } = moving(cube, drawn, [next])
  for (const x of [1, 2, 3]) {
    cube.position.set(x, 0, 0)
    poses.moved(cube)
    frame()
    assert.deepEqual(
      [rowOf(drawn), rowOf(next)],
      [
        [x, 1],
        [x, 0],
      ],
      `at ${x}: both where it stands`,
    )
    // Sent, the poses the last image drew follow it: its first image on it moves it a frame's way.
    assert.ok(sends(next), `at ${x}: the row it moves to sent`)
  }
})

test('the rows an instanced mesh moves to follow its world under its composition, hidden: a move sends its world alone for them all', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 2)
  for (let at = 0; at < 2; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const drawn = seatOn(2),
    next = seatOn(2)
  const { poses, frame, sends, links, linked } = moving(trees, drawn, [next], true)
  poses.moved(trees)
  frame()
  assert.deepEqual(rowOf(next, 1), [1, 0], 'written whole with it, hidden')
  assert.ok(linked[0]?.whole && links(next, 0) && links(next, 1), 'linked whole with its own')
  trees.position.set(5, 0, 0)
  poses.moved(trees)
  frame()
  assert.deepEqual(linked, [{ node: trees, links: [], whole: false }], 'its world alone')
  assert.deepEqual([rowOf(drawn, 1)[0], rowOf(next, 1)[0]], [1, 1], 'the session composes them all')
  assert.ok(!sends(next, 0) && !sends(next, 1), 'no row of them written nor sent')
  trees.setMatrixAt(1, new Matrix4().makeTranslation(2, 0, 0))
  poses.instances(trees, 1, 1)
  frame()
  assert.deepEqual(
    [rowOf(drawn, 1), rowOf(next, 1)],
    [
      [7, 1],
      [7, 0],
    ],
    'a placement written in both',
  )
  assert.ok(links(drawn, 1) && links(next, 1), 'and linked again in both')
})

/** A child under a parent, the row it is drawn from (`drawn`) and the one it moves to (`next`), each
 *  a row of its own batch. */
function parented() {
  const parent = object.group(),
    child = object.mesh(geometry.box(1, 1, 1))
  parent.add(child)
  return { parent, child, drawn: seatOn(1), next: seatOn(1) }
}

test('a parent whose child moves to another row composes that row with the child’s: a move of it sends its world alone', () => {
  const { parent, child, drawn, next } = parented()
  const { poses, frame, sends, links, linked } = moving(child, drawn, [next], true, parent)
  poses.moved(parent)
  frame()
  assert.ok(linked[0]?.node === parent && links(drawn) && links(next), 'both rows linked under it')
  parent.position.set(4, 0, 0)
  poses.moved(parent)
  frame()
  assert.deepEqual(linked, [{ node: parent, links: [], whole: false }], 'its world alone')
  assert.ok(!sends(drawn) && !sends(next), 'no row written: the session composes both')
})

test('a parent composed before its child moves to another row is written whole and linked again with that row at the next seat epoch: the row follows it', () => {
  const { parent, child, drawn, next } = parented()
  const moves: Seat[] = []
  const { poses, frame, links, linked, composer } = moving(child, drawn, moves, true, parent)
  poses.moved(parent)
  frame()
  assert.ok(links(drawn) && !links(next), 'composed with the row it is drawn from')
  // The child given another batch: every seating moves the seat epoch (`contents.ts`, `seat`).
  moves.push(next)
  composer.epoch++
  parent.position.set(4, 0, 0)
  poses.moved(parent)
  frame()
  assert.deepEqual(rowOf(next), [4, 0], 'written at the parent’s world, hidden')
  assert.ok(linked.some((call) => call.node === parent && call.whole) && links(next), 'linked')
  parent.position.set(6, 0, 0)
  poses.moved(parent)
  frame()
  assert.deepEqual(linked, [{ node: parent, links: [], whole: false }], 'then its world alone')
})

test('an instanced mesh composed keeps its link when another’s seat moves the epoch, and is linked again when a row of its own does', () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 2)
  for (let at = 0; at < 2; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const drawn = seatOn(2),
    next = seatOn(2),
    moves: Seat[] = []
  const { poses, frame, sends, links, linked, composer } = moving(trees, drawn, moves, true)
  poses.moved(trees)
  frame()
  assert.ok(linked[0]?.whole && links(drawn, 1), 'linked whole')
  // Another object of the world is added: the seat epoch moves, its rows stand.
  composer.epoch++
  frame()
  assert.deepEqual(linked, [], 'not linked again')
  assert.ok(!sends(drawn, 0) && !sends(drawn, 1), 'none of its rows written')
  trees.position.set(4, 0, 0)
  poses.moved(trees)
  frame()
  assert.deepEqual(linked, [{ node: trees, links: [], whole: false }], 'a move: its world alone')
  moves.push(next)
  composer.epoch++
  poses.moved(trees)
  frame()
  assert.ok(linked.some(({ whole }) => whole) && links(next, 1), 'a row of its own: linked again')
})
