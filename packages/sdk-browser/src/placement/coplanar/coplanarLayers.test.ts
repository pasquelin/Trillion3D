import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { flatFaces, type FlatFaces } from './flatFaces.ts'
import {
  createCoplanarLayers,
  FLUSH_COST,
  WALKED_FACE,
  type CoplanarFlush,
} from './coplanarLayers.ts'
import { boxTriangles, quad } from './coplanar.fixture.ts'
import { objectOffsetRow } from '../../geometry/rows/page/offsetRow.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { offsetSwitchEdits } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { settledRt } from '../../frame/loop/hold.fixture.ts'
import { unsettledMask, unsettledReasons } from '../../frame/loop/unsettled.ts'
import type { SessionCoplanar } from './sessionCoplanar.ts'

/** A placement of the tests: its faces, the side it shows, where it stands and its order. */
type Placed = {
  faces: FlatFaces
  shown?: number
  at?: [number, number, number]
  order?: number
  hidden?: boolean
}

/** A detector over `placed`, by rank: its placements' worlds are translations. */
function world(placed: Placed[]) {
  const matrix = (p: Placed) => {
    const [x, y, z] = p.at ?? [0, 0, 0]
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
  }
  const layers = createCoplanarLayers({
    faces: (r) => (placed[r].hidden ? undefined : placed[r].faces),
    shown: (r) => placed[r].shown ?? 1,
    world: (r) => matrix(placed[r]),
    order: (r) => placed[r].order ?? 0,
  })
  const changes: number[] = []
  let last: CoplanarFlush = { deepest: 0, clamped: 0, walked: 0, laid: 0 }
  const flush = () => {
    last = layers.flush((r) => changes.push(r))
    return placed.map((_, r) => layers.layerOf(r))
  }
  return { layers, flush, changes, last: () => last }
}

test('a flat face table keeps one group a plane: a quad one, a box six, each mask covering its rectangle', () => {
  const one = quad(0, 0, 2, 1)
  assert.equal(one.count, 1)
  assert.ok(one.masks.every((w) => w === 0xffffffff))
  const box = boxTriangles()
  assert.equal(flatFaces(box.points, box.index).count, 6)
})

test('two crossed quads of one plane: the later placed one layer up; an edge-sharing one, one a millimetre above and one facing away stay down', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1) },
    { faces: quad(0.5, -0.5, 1.5, 1.5) },
    { faces: quad(2, 0, 3, 1) },
    { faces: quad(0, 0, 2, 1, 0.001) },
    { faces: quad(0, 0, 2, 1, 0, true) },
  ]
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1, 0, 0, 0])
})

test('a quad in the gap of a face of two pieces overlaps its rectangle, not it: no layer; a chain moved at its foot comes down whole', () => {
  const ends = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 3, 0, 0, 4, 0, 0, 4, 0, 1, 3, 0, 1]
  const apart: Placed[] = [
    { faces: flatFaces(ends, [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]) },
    { faces: quad(1.5, 0, 2.5, 1) },
  ]
  const w = world(apart)
  apart.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 0])
  // The third overlaps the second alone: when the first leaves, the second comes down, and the third with it.
  const chain: Placed[] = [
    { faces: quad(0, 0, 1, 1) },
    { faces: quad(0.5, 0, 1.5, 1) },
    { faces: quad(1.2, 0, 2, 1) },
  ]
  const c = world(chain)
  chain.forEach((_, r) => c.layers.place(r))
  assert.deepEqual(c.flush(), [0, 1, 2])
  chain[0].at = [-5, 0, 0]
  c.layers.move(0)
  assert.deepEqual(c.flush(), [0, 0, 1])
})

test('a face shown on both sides fights the one facing away; the order of each pair is its serial', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1) },
    { faces: quad(0, 0, 2, 1, 0, true), shown: 0 },
  ]
  const w = world(placed)
  w.layers.place(0)
  w.layers.place(1)
  assert.deepEqual(w.flush(), [0, 1])
})

test('renderOrder decides before the serial, and a change of it orders the pair again', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1), order: 1 },
    { faces: quad(0.5, -0.5, 1.5, 1.5) },
  ]
  const w = world(placed)
  w.layers.place(0)
  w.layers.place(1)
  assert.deepEqual(w.flush(), [1, 0])
  placed[0].order = -1
  w.layers.move(0)
  assert.deepEqual(w.flush(), [0, 1])
})

test('a move away releases the layer, a move back takes it again, hiding one brings those above it down', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1) },
    { faces: quad(0.5, -0.5, 1.5, 1.5) },
    { faces: quad(1, 0, 1.4, 0.4) },
  ]
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1, 2])
  placed[1].at = [5, 0, 0]
  w.layers.move(1)
  assert.deepEqual(w.flush(), [0, 0, 1])
  placed[1].at = [0, 0, 0]
  w.layers.move(1)
  assert.deepEqual(w.flush(), [0, 1, 2])
  placed[0].hidden = true
  w.layers.move(0)
  assert.deepEqual(w.flush(), [0, 0, 1])
  // Nothing marked, nothing looked at: a still world costs no flush.
  w.changes.length = 0
  assert.equal(w.layers.pending, false)
  w.flush()
  assert.deepEqual(w.changes, [])
})

test('a wall holding posters that do not overlap lifts each one layer; posters stacked go up one a poster', () => {
  const placed: Placed[] = [{ faces: quad(0, 0, 10, 10) }]
  for (let k = 0; k < 4; k++) placed.push({ faces: quad(2 * k + 0.5, 1, 2 * k + 1.5, 2) })
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1, 1, 1, 1])
})

test('every order of arrival gives the same layers: placed one by one, at once, or moved in another order', () => {
  const make = (): Placed[] => [
    { faces: quad(0, 0, 4, 4) },
    { faces: quad(1, 1, 3, 3) },
    { faces: quad(2, 2, 5, 5), order: 2 },
    { faces: quad(0.5, 0.5, 1.5, 3.5) },
  ]
  const atOnce = world(make())
  for (let r = 0; r < 4; r++) atOnce.layers.place(r)
  const expected = atOnce.flush()
  const oneByOne = world(make())
  let got: number[] = []
  for (let r = 0; r < 4; r++) {
    oneByOne.layers.place(r)
    got = oneByOne.flush()
  }
  assert.deepEqual(got, expected)
  assert.deepEqual(expected, [0, 1, 2, 2])
  // Moved away and back, the moves marked in two orders: the same.
  for (const order of [
    [0, 1, 2, 3],
    [3, 2, 1, 0],
  ]) {
    const placed = make()
    const w = world(placed)
    for (let r = 0; r < 4; r++) w.layers.place(r)
    w.flush()
    for (const r of order) {
      placed[r].at = [20 * (r + 1), 0, 0]
      w.layers.move(r)
    }
    w.flush()
    for (const r of order) {
      placed[r].at = [0, 0, 0]
      w.layers.move(r)
    }
    assert.deepEqual(w.flush(), expected)
  }
})

test('a crowd placed at once is looked at a flush’s cost at a time, oldest first, pending till the last: the layers one flush of all would give', () => {
  // Pairs of crossed quads, a pair a few metres from the next, all in one plane: each walked, each pair's later quad one layer
  // up — more than one flush can pay.
  const placed: Placed[] = []
  for (let k = 0; k < FLUSH_COST / WALKED_FACE; k++)
    placed.push(
      { faces: quad(0, 0, 2, 1), at: [4 * k, 0, 0] },
      { faces: quad(0.5, -0.5, 1.5, 1.5), at: [4 * k, 0, 0] },
    )
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  const first = w.flush()
  // The oldest first: a run laid out, the rest waiting on layer 0.
  const cut = first.findIndex((layer, r) => r % 2 === 1 && layer === 0)
  assert.ok(cut > 2 && cut < placed.length, `cut ${cut}`)
  assert.deepEqual(
    first.slice(0, cut),
    first.slice(0, cut).map((_, r) => r % 2),
  )
  assert.ok(first.slice(cut).every((layer) => layer === 0))
  assert.equal(w.layers.pending, true)
  // A still view keeps drawing while placements wait: each image flushes more of them.
  const rt = settledRt()
  rt.vis.coplanar = { layers: w.layers } as SessionCoplanar
  const waits = () => unsettledReasons(unsettledMask(rt)).includes('coplanarPending')
  assert.equal(waits(), true)
  let layers = first,
    flushes = 1
  while (w.layers.pending) {
    layers = w.flush()
    flushes++
  }
  // Some two and a half flushes' cost: three.
  assert.equal(flushes, 3)
  assert.equal(waits(), false)
  assert.deepEqual(
    layers,
    placed.map((_, r) => r % 2),
  )
})

test('placements that kept their pose since the flush before are looked at first: a pair come to rest takes its layers the next flush, however many bodies still move ahead of it', () => {
  // Quads each in a plane of its own, moved before every flush: more than two flushes' cost, all marked before the pair.
  const crowd = 2 * FLUSH_COST + 8
  const placed: Placed[] = Array.from({ length: crowd }, (_, k) => ({
    faces: quad(0, 0, 1, 1),
    at: [0, 0.01 * k, 0] as [number, number, number],
  }))
  placed.push(
    { faces: quad(0, 0, 2, 1), at: [50, -5, 0] },
    { faces: quad(0.5, -0.5, 1.5, 1.5), at: [50, -5, 0] },
  )
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  const pair = () => w.flush().slice(crowd)
  // All just placed, all moving: the crowd, marked first, takes the flush.
  assert.deepEqual(pair(), [0, 0])
  for (let r = 0; r < crowd; r++) {
    placed[r].at![0]++
    w.layers.move(r)
  }
  // The pair kept its pose: looked at before the crowd that still moves.
  assert.deepEqual(pair(), [0, 1])
  assert.equal(w.layers.pending, true)
})

test('a placement whose faces lie in planes no other face lies in walks none and is not laid out, placed or moved; a pair sharing a plane is', () => {
  const crate = flatFaces(boxTriangles(1).points, boxTriangles(1).index)
  // Crates along a slant: no two faces in one plane.
  const placed: Placed[] = Array.from({ length: 50 }, (_, k) => ({
    faces: crate,
    at: [0.37 * k, 0.53 * k, 0.71 * k] as [number, number, number],
  }))
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.ok(w.flush().every((layer) => layer === 0))
  assert.deepEqual([w.last().walked, w.last().laid], [0, 0])
  placed.forEach((p, r) => {
    p.at![0] += 5
    w.layers.move(r)
  })
  w.flush()
  assert.deepEqual([w.last().walked, w.last().laid], [0, 0])
  assert.equal(w.layers.pending, false)
  placed.push(
    { faces: quad(0, 0, 2, 1), at: [100, 0, 0] },
    { faces: quad(0.5, -0.5, 1.5, 1.5), at: [100, 0, 0] },
  )
  w.layers.place(50)
  w.layers.place(51)
  assert.deepEqual(w.flush().slice(50), [0, 1])
  assert.ok(w.last().walked > 0 && w.last().laid > 0)
  // The upper lifted into a plane of its own: alone, it comes down to layer 0.
  placed[51].at = [100, 3.3, 0]
  w.layers.move(51)
  assert.deepEqual(w.flush().slice(50), [0, 0])
})

test('a stack deeper than the layers is held at the last and counted', () => {
  const placed: Placed[] = []
  for (let k = 0; k < MAX_DEPTH_LAYER + 3; k++)
    placed.push({ faces: quad(k * 0.01, 0, 1 + k * 0.01, 1) })
  const w = world(placed)
  placed.forEach((_, r) => w.layers.place(r))
  const layers = w.flush()
  assert.deepEqual(layers.slice(0, MAX_DEPTH_LAYER + 1), [...Array(MAX_DEPTH_LAYER + 1).keys()])
  assert.deepEqual(layers.slice(MAX_DEPTH_LAYER + 1), [MAX_DEPTH_LAYER, MAX_DEPTH_LAYER])
  assert.deepEqual([w.last().deepest, w.last().clamped], [MAX_DEPTH_LAYER, 2])
})

test('renderOrder is an object switch: a write is heard, its row carries it, a value not finite is refused', () => {
  const mesh = object.mesh(geometry.plane(1, 1))
  assert.equal(mesh.renderOrder, 0)
  const before = offsetSwitchEdits()
  mesh.renderOrder = 3
  assert.equal(mesh.renderOrder, 3)
  assert.ok(offsetSwitchEdits() > before)
  assert.equal(objectOffsetRow(mesh, [0, 0, 0]).order, 3)
  assert.throws(() => {
    mesh.renderOrder = Number.NaN
  })
})
