// The coplanar layers of placed faces (`coplanarLayers.ts`): who lies in one plane with whom, who shows, and how a move, a
// hide or an order changes it; every order of arrival gives the same layers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LINE_DEPTH_LAYER, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { flatFaces, largest } from './flatFaces.ts'
import { boxTriangles, placedWorld, quad, stackedQuads, type Placed } from './coplanar.fixture.ts'
import { DEEPEST_PLACED_LAYER } from './coplanarLayers.ts'
import { objectOffsetRow } from '../../geometry/rows/page/offsetRow.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { offsetSwitchEdits } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'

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
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1, 0, 0, 0])
})

test('a quad in the gap of a face of two pieces overlaps its rectangle, not it: no layer; a chain moved at its foot comes down whole', () => {
  const ends = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 3, 0, 0, 4, 0, 0, 4, 0, 1, 3, 0, 1]
  const apart: Placed[] = [
    { faces: flatFaces(ends, [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]) },
    { faces: quad(1.5, 0, 2.5, 1) },
  ]
  const w = placedWorld(apart)
  apart.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 0])
  // The third overlaps the second alone: when the first leaves, the second comes down, and the third with it.
  const chain: Placed[] = [
    { faces: quad(0, 0, 1, 1) },
    { faces: quad(0.5, 0, 1.5, 1) },
    { faces: quad(1.2, 0, 2, 1) },
  ]
  const c = placedWorld(chain)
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
  const w = placedWorld(placed)
  w.layers.place(0)
  w.layers.place(1)
  assert.deepEqual(w.flush(), [0, 1])
})

test('renderOrder decides before the serial, and a change of it orders the pair again', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1), order: 1 },
    { faces: quad(0.5, -0.5, 1.5, 1.5) },
  ]
  const w = placedWorld(placed)
  w.layers.place(0)
  w.layers.place(1)
  assert.deepEqual(w.flush(), [1, 0])
  placed[0].order = -1
  w.layers.move(0)
  assert.deepEqual(w.flush(), [0, 1])
})

test('a move away releases the layer, a move back takes it again, hiding one brings those above it down', () => {
  const { placed, w } = stackedQuads()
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

test('a poster seated anew rises over the one that lay over it, which comes down onto the wall alone', () => {
  const placed: Placed[] = [
    { faces: quad(0, 0, 4, 4) },
    { faces: quad(1, 1, 3, 3) },
    { faces: quad(1.5, 1.5, 3.5, 3.5) },
  ]
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1, 2])
  w.layers.place(1)
  assert.deepEqual(w.flush(), [0, 2, 1])
})

test('a wall holding posters that do not overlap lifts each one layer; posters stacked go up one a poster', () => {
  const placed: Placed[] = [{ faces: quad(0, 0, 10, 10) }]
  for (let k = 0; k < 4; k++) placed.push({ faces: quad(2 * k + 0.5, 1, 2 * k + 1.5, 2) })
  const w = placedWorld(placed)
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
  const atOnce = placedWorld(make())
  for (let r = 0; r < 4; r++) atOnce.layers.place(r)
  const expected = atOnce.flush()
  const oneByOne = placedWorld(make())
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
    const w = placedWorld(placed)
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

test('a stack deeper than the layers is held at the last and counted, a line lying on it still drawn over it', () => {
  const placed: Placed[] = []
  for (let k = 0; k < MAX_DEPTH_LAYER + 3; k++)
    placed.push({ faces: quad(k * 0.01, 0, 1 + k * 0.01, 1) })
  placed.push({ over: true })
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  const layers = w.flush()
  const faces = layers.slice(0, -1),
    line = layers.at(-1)!
  const top = DEEPEST_PLACED_LAYER
  assert.deepEqual(faces.slice(0, top + 1), [...Array(top + 1).keys()])
  assert.ok(
    faces.slice(top + 1).every((layer) => layer === top),
    'the others share the last',
  )
  assert.deepEqual([w.last().deepest, w.last().clamped], [top, faces.length - top - 1])
  // The layer the decode draws a cluster on: its own and its placement's, capped at the deepest.
  const drawn = (layer: number, own: number) => Math.min(own + layer, MAX_DEPTH_LAYER)
  const over = drawn(line, LINE_DEPTH_LAYER)
  assert.ok(
    faces.every((layer) => over > drawn(layer, 0)),
    `the line on ${over}, over every face, the deepest's too`,
  )
})

test('a line takes the deepest layer a placement holds, which its own lifts it above: over a poster on a wall, over a poster on that one, back down with them', () => {
  const placed: Placed[] = [{ faces: quad(0, 0, 4, 4) }, { over: true }]
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 0], 'no face layered: the line on its own layer alone')
  // Its own layer over every face's: drawn over the one it lies on, whichever.
  const lifted = () => {
    const layers = w.flush()
    for (let r = 2; r < placed.length; r++) assert.ok(LINE_DEPTH_LAYER + layers[1] > layers[r])
    return layers
  }
  placed.push({ faces: quad(1, 1, 2, 2) })
  w.layers.place(2)
  w.changes.length = 0
  assert.deepEqual(lifted(), [0, 1, 1], 'a poster on the wall')
  assert.ok(w.changes.includes(1), 'the line’s record written again')
  placed.push({ faces: quad(1.2, 1.2, 1.8, 1.8) })
  w.layers.place(3)
  assert.deepEqual(lifted(), [0, 2, 1, 2], 'a poster on the poster')
  // What a ray's batch reads of the layers held (`../../lighting/rays/raySources.ts`).
  assert.equal(w.layers.deepest, 2)
  placed[2].hidden = placed[3].hidden = true
  w.layers.move(2)
  w.layers.move(3)
  w.changes.length = 0
  assert.deepEqual(w.flush(), [0, 0, 0, 0], 'the posters gone')
  assert.ok(w.changes.includes(1), 'the line’s record written again')
  assert.equal(w.layers.deepest, 0)
})

test('a line takes the deepest layer the compiler stacked a face to too: over a decal compiled onto a wall, over a poster placed on it', () => {
  const placed: Placed[] = [{ faces: quad(0, 0, 4, 4) }, { over: true }]
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  // A compiled wall whose decal lies two layers up: the line one step over it.
  assert.deepEqual(w.flush(2), [0, 2])
  placed.push({ faces: quad(1, 1, 2, 2) }, { faces: quad(1.2, 1.2, 1.8, 1.8) })
  w.layers.place(2)
  w.layers.place(3)
  assert.deepEqual(w.flush(2), [0, 2, 1, 2], 'the placed stack as deep: the line on it')
  // A compiled model joins, stacked to the deepest layer a cluster takes: the line is held at the deepest a placement
  // takes, its own step the decode's last.
  placed.push({})
  w.layers.place(4)
  assert.deepEqual(w.flush(MAX_DEPTH_LAYER).slice(0, 2), [0, DEEPEST_PLACED_LAYER])
})

test('renderOrder: a page’s write is heard by the readers of the rows, its row carries it, a value not finite is refused', () => {
  const mesh = object.mesh(geometry.plane(1, 1))
  assert.equal(mesh.renderOrder, 0)
  const before = offsetSwitchEdits()
  mesh.renderOrder = 3
  assert.equal(mesh.renderOrder, 3)
  assert.ok(offsetSwitchEdits() > before, 'heard as a switch is')
  assert.equal(objectOffsetRow(mesh, [0, 0, 0]).order, 3)
  const held = offsetSwitchEdits()
  mesh.renderOrder = 3
  assert.equal(offsetSwitchEdits(), held, 'the order it holds: nothing heard')
  assert.throws(() => {
    mesh.renderOrder = Number.NaN
  }, TypeError)
  assert.equal(mesh.renderOrder, 3)
})

// A curved mesh is as many planes as triangles: its million groups were sorted whole for the 64
// kept (#1677). The bounded selection keeps the ones the sort kept, in its order, ties of area
// included.
test('the largest groups kept are those a whole sort keeps, in its order', () => {
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const groups = Array.from({ length: 5000 }, (_, t) => ({
    area: Math.floor(next() * 300) / 4,
    tris: [t],
  }))
  for (let at = groups.length - 1; at > 0; at--) {
    const k = Math.floor(next() * (at + 1))
    ;[groups[at], groups[k]] = [groups[k], groups[at]]
  }
  const sorted = [...groups].sort((a, b) => b.area - a.area || a.tris[0] - b.tris[0])
  for (const most of [1, 64, 6000]) assert.deepEqual(largest(groups, most), sorted.slice(0, most))
})
