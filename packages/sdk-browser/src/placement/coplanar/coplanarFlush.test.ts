// What a flush of the coplanar layers looks at (`coplanarLayers.ts`, `FLUSH_COST`): a crowd a flush's cost at a time, the
// placements at rest before those still moving, a still view drawing on while any waits (`coplanarPending`), and a face alone
// in its planes walked and laid out by none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { flatFaces } from './flatFaces.ts'
import { FLUSH_COST, WALKED_FACE } from './coplanarLayers.ts'
import { boxTriangles, placedWorld, quad, type Placed } from './coplanar.fixture.ts'
import { settledRt } from '../../frame/loop/hold.fixture.ts'
import { unsettledMask, unsettledReasons } from '../../frame/loop/unsettled.ts'
import type { SessionCoplanar } from './sessionCoplanar.ts'

test('a crowd placed at once is looked at a flush’s cost at a time, oldest first, pending till the last: the layers one flush of all would give', () => {
  // Pairs of crossed quads, a pair a few metres from the next, all in one plane: each walked, each pair's later quad one layer
  // up — more than one flush can pay.
  const placed: Placed[] = []
  for (let k = 0; k < FLUSH_COST / WALKED_FACE; k++)
    placed.push(
      { faces: quad(0, 0, 2, 1), at: [4 * k, 0, 0] },
      { faces: quad(0.5, -0.5, 1.5, 1.5), at: [4 * k, 0, 0] },
    )
  const w = placedWorld(placed)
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
  const w = placedWorld(placed)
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
  const w = placedWorld(placed)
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
