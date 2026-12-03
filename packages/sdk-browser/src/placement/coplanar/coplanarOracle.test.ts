// The coplanar layers against a search by brute force (`coplanarLayers.ts`): on worlds drawn from a
// seed — quads and boxes of drawn sizes, turns, mirrors and scales, laid on shared planes or a hair
// off them, near the world's origin and far from it, shown on either side or both, ordered or not,
// arriving in a drawn order, then moved, hidden, shown, ordered again and seated anew —, every
// image's layers are those every pair of placed faces gives, and a crowd placed or moved at once
// gives them once its last flush is in. Faces lying on the edges of the plane map's cells, or a
// hair either side, meet as any pair does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlacedFaces } from './placedFaces.ts'
import { DEEPEST_PLACED_LAYER, type CoplanarLayers } from './coplanarLayers.ts'
import { quad } from './coplanar.fixture.ts'
import { drawnWorld, OFFSET_EDGES, type Body } from './coplanarDrawn.fixture.ts'

/** The layers every pair of placed faces gives: two placements meet where a face of each lies in
 *  one plane with the other's, shown the same way, and overlaps it (`placedFaces.ts`); each takes
 *  the layer over the deepest of those under it, by order then serial, held at
 *  `DEEPEST_PLACED_LAYER`. */
function bruteLayers(bodies: Body[]) {
  const pool = createPlacedFaces()
  const entries: number[] = [],
    owners: number[] = []
  bodies.forEach((b, r) => {
    if (!b.serial || b.hidden) return
    for (let k = 0; k < b.faces.count; k++)
      for (const sign of [1, -1])
        if (b.shown === 0 || b.shown === sign) {
          entries.push(pool.place(b.faces, k, b.world, sign))
          owners.push(r)
        }
  })
  const meets = bodies.map(() => new Set<number>())
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++) {
      if (owners[i] === owners[j] || !pool.coplanar(entries[i], entries[j])) continue
      if (!pool.overlap(entries[i], entries[j])) continue
      meets[owners[i]].add(owners[j])
      meets[owners[j]].add(owners[i])
    }
  const under = (a: number, b: number) =>
    bodies[a].order < bodies[b].order ||
    (bodies[a].order === bodies[b].order && bodies[a].serial < bodies[b].serial)
  const placed = bodies.flatMap((b, r) => (b.serial ? [r] : []))
  placed.sort((a, b) => (under(a, b) ? -1 : under(b, a) ? 1 : 0))
  const layers = bodies.map(() => 0)
  for (const r of placed) {
    let below = -1
    for (const x of meets[r]) if (under(x, r)) below = Math.max(below, layers[x])
    layers[r] = Math.min(below + 1, DEEPEST_PLACED_LAYER)
  }
  return layers
}

const none = () => {}

/** Every body's layer, the detector's and the brute force's. */
const layersOf = (layers: CoplanarLayers, bodies: Body[]) => ({
  got: bodies.map((_, r) => layers.layerOf(r)),
  want: bruteLayers(bodies),
})

/** A world drawn from `seed` — on the edges of the plane map's cells with `edges` — played for
 *  `images` images: a few arrivals in a drawn order and a few moves, hides, shows, orders and —
 *  with `seats` — seats anew an image, each image's layers matched against the brute force's; a
 *  digest of them all. */
function play(seed: number, images: number, seats: boolean, far = 0, edges = false) {
  const w = drawnWorld(seed, 36, far, edges)
  const waiting = w.bodies.map((_, r) => r)
  for (let i = waiting.length - 1; i > 0; i--) {
    const j = Math.floor(w.random() * (i + 1))
    ;[waiting[i], waiting[j]] = [waiting[j], waiting[i]]
  }
  const acts = seats ? ['move', 'move', 'hide', 'order', 'seat'] : ['move', 'move', 'hide', 'order']
  let digest = 0
  for (let image = 0; image < images; image++) {
    for (let k = 0; k < 3 && waiting.length; k++) w.place(waiting.pop()!)
    for (let k = 0; k < 4; k++) {
      const r = Math.floor(w.random() * w.bodies.length),
        body = w.bodies[r]
      if (!body.serial) continue
      const act = w.pick(acts)
      if (act === 'seat') {
        w.place(r)
        continue
      }
      if (act === 'move') w.pose(body)
      else if (act === 'hide') body.hidden = !body.hidden
      else body.order = w.pick([0, 1, -1])
      w.layers.move(r)
    }
    w.layers.flush(none)
    assert.equal(w.layers.pending, false, `seed ${seed}, image ${image}: all looked at`)
    const { got, want } = layersOf(w.layers, w.bodies)
    assert.deepEqual(got, want, `seed ${seed}, image ${image}`)
    for (const layer of got) digest = (Math.imul(digest, 31) + layer) | 0
  }
  return digest
}

const SEEDS = Array.from({ length: 12 }, (_, k) => 101 + k)

test('every image of worlds drawn from a seed gives the layers of every pair of placed faces: arrivals, moves, hides, shows and orders, near the origin and far from it', () => {
  const digests = SEEDS.map((seed, k) => play(seed, 40, false, k % 3 === 2 ? 3000 : 0))
  console.log(`TRY oracle digests ${digests.join(' ')}`)
})

test('and with placements seated anew among them: the one seated rises over those it lay under, which come down to what lies under them', () => {
  for (const seed of SEEDS) play(seed, 40, true)
})

/** Every order three placements may arrive in: each first, then either of the others. */
const ARRIVALS = [0, 1, 2].flatMap((a) => [1, 2].map((k) => [a, (a + k) % 3, (a + 3 - k) % 3]))

/** Three quads, the middle one on the offset edge `at`, the others `within` — the most one plane's
 *  offsets differ by there — under and over it, shown `shown`, placed in the order `arrival`: the
 *  detector's layers and the brute force's. Whichever lies in the cell under the edge is to meet
 *  the one on it; the offsets are exact to the bit. */
function edgeStack(at: number, within: number, shown: number, arrival: readonly number[]) {
  const w = drawnWorld(1, 3, 0)
  w.bodies.forEach((b, r) => {
    b.faces = quad(0, 0, 1, 1)
    b.shown = shown
    b.order = 0
    b.world.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, at + (r - 1) * within, 0, 1])
  })
  for (const r of arrival) w.place(r)
  w.layers.flush(none)
  return layersOf(w.layers, w.bodies)
}

test('faces of one plane on either side of an edge of the plane map’s cells, or on it, meet as every pair does: offsets and normals on an edge, a hair or the most one plane’s differ by off it, near the origin and past a kilometre, in every order of arrival', () => {
  for (const { at, within } of OFFSET_EDGES)
    for (const shown of [1, -1])
      for (const arrival of ARRIVALS) {
        const { got, want } = edgeStack(at, within, shown, arrival)
        const what = `edge ${at}, shown ${shown}, arrival ${arrival.join(' ')}`
        assert.notDeepEqual(want, [0, 0, 0], `${what}: they fight`)
        assert.deepEqual(got, want, what)
      }
  for (const seed of SEEDS) play(seed, 40, true, 0, true)
})

test('a crowd placed at once, then moved at once, gives the layers of every pair once its last flush is in', () => {
  const w = drawnWorld(907, 400, 0)
  for (let r = 0; r < w.bodies.length; r++) w.place(r)
  let flushes = 0
  for (let round = 0; round < 2; round++) {
    while (w.layers.pending) {
      w.layers.flush(none)
      flushes++
    }
    const { got, want } = layersOf(w.layers, w.bodies)
    assert.deepEqual(got, want, `round ${round}`)
    for (let r = 0; r < w.bodies.length; r += 2) {
      w.pose(w.bodies[r])
      w.layers.move(r)
    }
  }
  console.log(`TRY oracle crowd: ${flushes} flushes`)
})
