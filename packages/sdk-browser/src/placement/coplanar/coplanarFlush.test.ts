// What a flush of the coplanar layers looks at (`coplanarLayers.ts`, `FLUSH_COST`): a crowd a
// flush's budgets at a time, the placements at rest before those still moving, a still view drawing
// on while any waits (`coplanarPending`), a face alone in its planes walked and laid out by none,
// what its looks visit, the layouts a change carries all done within it, none laid out above a
// placement that stays under it, and no shape waiting more flushes than its faces alone give it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { flatFaces } from './flatFaces.ts'
import { FLUSH_COST, type CoplanarLayers } from './coplanarLayers.ts'
import {
  boxTriangles,
  clutteredFloor,
  placedWorld,
  quad,
  TILES,
  tiledGround,
  type Floor,
  type Placed,
} from './coplanar.fixture.ts'
import { drawnWorld } from './coplanarDrawn.fixture.ts'
import { settledRt } from '../../frame/loop/hold.fixture.ts'
import { unsettledMask, unsettledReasons } from '../../frame/loop/unsettled.ts'
import type { SessionCoplanar } from './sessionCoplanar.ts'

/** `count` pairs of crossed quads, a pair a few metres from the next, all in one plane. */
const crossedPairs = (count: number): Placed[] =>
  Array.from({ length: count }, (_, k): Placed[] => [
    { faces: quad(0, 0, 2, 1), at: [4 * k, 0, 0] },
    { faces: quad(0.5, -0.5, 1.5, 1.5), at: [4 * k, 0, 0] },
  ]).flat()

test('a crowd placed at once is looked at a flush’s cost at a time, oldest first, pending till the last: the layers one flush of all would give', () => {
  // Each pair's later quad one layer up — more than one flush can pay: two and a half flushes'
  // cost, the crowd ending halfway between where the second and the third flush of a larger one
  // end. What it holds: the oldest looked at first, the others waiting on layer 0 while a still
  // view draws on, and the last flush leaving the layers one flush of all would give. What it does
  // not: how much a flush looks at — sized on the flushes of a larger crowd of its shape, it takes
  // three of them almost by construction; the budgets are held by the tests below.
  const larger = crossedPairs(FLUSH_COST / 8)
  const l = placedWorld(larger)
  larger.forEach((_, r) => l.layers.place(r))
  const ends: number[] = []
  for (let k = 0; k < 3; k++) {
    l.flush()
    ends.push(larger.length - l.layers.detector.dirtyCount)
  }
  assert.equal(l.layers.pending, true)
  const placed = crossedPairs(Math.round((ends[1] + ends[2]) / 4))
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

/** The floor the layers are counted on: tiles, crates in rows, curved bodies filling the fine
 *  grids. */
const COUNTED: Floor = { tiles: 1200, crates: 300, spheres: 400 }

/** How far the `k`th crate of a crowd slides: to a plane of its own, whatever the others do. */
const step = (k: number) => 0.01 + 0.005 * k

/** The most a flush of `floor` visits for one of `crates` slid alone, and back. */
function mostOne(floor: ReturnType<typeof clutteredFloor>, crates: readonly number[]) {
  let most = 0
  crates.forEach((crate, k) => {
    floor.slide([crate], step(k))
    most = Math.max(most, floor.flush().visited)
    floor.slide([crate], -step(k))
    floor.flush()
  })
  return most
}

test('where its faces run out first, a flush’s looks visit at most its cost and one placement’s more, a crate among curved bodies’ facets at most twice what it visits on a bare floor: a crowd of crates moving, a ground looked at again under its tiles', () => {
  const floor = clutteredFloor(COUNTED),
    bare = clutteredFloor({ ...COUNTED, spheres: 0 })
  const crowd = floor.crates.slice(0, 120)
  // These crates meet nothing and the ground lays out itself alone: what these flushes visit is
  // what their looks visit. The layouts a change carries are bounded by nothing (the next test).
  // The facets lie in planes of their own: a crate's walk probes the tiers they fill, never
  // their cells.
  const one = mostOne(floor, crowd),
    alone = mostOne(bare, crowd)
  assert.ok(one <= 2 * alone, `one crate ${one} visits, ${alone} on a bare floor`)
  crowd.forEach((crate, k) => floor.slide([crate], step(k)))
  const visits: number[] = []
  while (floor.layers.pending) visits.push(floor.flush().visited)
  console.log(
    `TRY visits: one crate ${one}, bare ${alone}, the crowd's flushes ${visits.join(' ')}`,
  )
  assert.ok(visits.length > 1, 'more than one flush can pay')
  for (const v of visits) assert.ok(v <= FLUSH_COST + one, `${v} visits, one crate ${one}`)
  // The ground looked at again under its tiles, the sheet and the crates: its own walks.
  floor.layers.move(0)
  const ground = floor.flush().visited
  console.log(`TRY visits: the ground ${ground}`)
  assert.ok(ground <= FLUSH_COST, `${ground} visits`)
})

test('the layouts a change carries to the placements above it are all done within the flush that looks at it, whatever they visit, and its answer says what it visited: a ground ordered over ten thousand tiles and a sheet, then back under them', () => {
  const world = tiledGround(TILES),
    { detector } = world.layers
  // The ground's order, then the layers it gives: the ground's, every tile's, the sheet's.
  for (const [order, ground, tile, sheet] of [
    [1, 2, 0, 1],
    [0, 0, 1, 2],
  ]) {
    const before = detector.visits
    const done = world.orderGround(order)
    console.log(`TRY cascade: order ${order}, ${done.laid} laid out, ${done.visited} visits`)
    assert.equal(world.layers.pending, false)
    assert.equal(done.laid, TILES + 2, 'every tile, the sheet and the ground laid out again')
    const tiles = new Set(Array.from({ length: TILES }, (_, k) => world.layers.layerOf(k + 1)))
    assert.deepEqual(
      [world.layers.layerOf(0), [...tiles], world.layers.layerOf(world.sheetRank)],
      [ground, [tile], sheet],
    )
    assert.equal(done.visited, detector.visits - before, 'its answer says what it visited')
    assert.ok(done.visited > FLUSH_COST, `${done.visited} visits, past what its looks spend`)
  }
})

test('a placement looked at again where it stood, or moved under one that stays over it, lays out none above it: a ground under its tiles, a tile under a sheet', () => {
  const floor = clutteredFloor(COUNTED)
  floor.layers.move(0)
  assert.deepEqual([floor.flush().laid, floor.layers.pending], [1, false], 'the ground alone')
  const tile = floor.tiles[0]
  floor.slide([tile], 0.01)
  assert.equal(floor.flush().laid, 1, 'the tile alone')
  assert.deepEqual([floor.layers.layerOf(tile), floor.layers.layerOf(floor.sheetRank)], [1, 2])
})

/** Every flush `layers` takes till none waits, what each visited into `visits`; how many. */
function drain(layers: CoplanarLayers, visits: number[]) {
  let flushes = 0
  while (layers.pending) {
    visits.push(layers.flush(() => {}).visited)
    flushes++
  }
  return flushes
}

/** The floor the layers are counted on, its ground showing both sides. */
const DOUBLE: Floor = { ...COUNTED, double: true }

/** Placements slid an image on the floor the layers are counted on: the first `count` of a kind. */
const SLID = [
  { what: 'crates among curved bodies', floor: COUNTED, kind: 'crates', count: 20 },
  { what: 'crates on a two-sided ground', floor: DOUBLE, kind: 'crates', count: 20 },
  { what: 'twenty-six crates on a two-sided ground', floor: DOUBLE, kind: 'crates', count: 26 },
  { what: 'tiles under a sheet', floor: COUNTED, kind: 'tiles', count: 20 },
] as const

/** The flushes each shape takes, step by step, when a flush counts its faces alone
 *  (`FLUSH_FACES`). `FLUSH_COST` set to 0 leaves that budget alone: set it so and run this file to
 *  count them again. */
const FACES_ALONE: Record<string, readonly number[]> = {
  crowd: [5, 5],
  'crates among curved bodies': [1, 1, 1],
  'crates on a two-sided ground': [1, 1, 1],
  'twenty-six crates on a two-sided ground': [1, 1, 1],
  'tiles under a sheet': [1, 1, 1],
}

test('no shape waits more flushes than a flush counting its faces alone gives it: a crowd of bodies placed at once, then half of it moved; twenty-six crates slid an image on a two-sided ground; the shapes the layers were counted on, crates among curved bodies, on a two-sided ground, tiles under a sheet', () => {
  const counted: { what: string; flushes: number[]; visits: number[] }[] = []
  const w = drawnWorld(907, 400, 0),
    crowd: number[] = []
  w.bodies.forEach((_, r) => w.place(r))
  const placed = drain(w.layers, crowd)
  for (let r = 0; r < w.bodies.length; r += 2) {
    w.pose(w.bodies[r])
    w.layers.move(r)
  }
  counted.push({ what: 'crowd', flushes: [placed, drain(w.layers, crowd)], visits: crowd })
  for (const { what, floor, kind, count } of SLID) {
    const f = clutteredFloor(floor),
      moved = f[kind].slice(0, count),
      visits: number[] = []
    const flushes = [0, 1, 2].map((image) => {
      f.slide(moved, image % 2 ? -0.01 : 0.01)
      return drain(f.layers, visits)
    })
    counted.push({ what, flushes, visits })
  }
  for (const { what, flushes, visits } of counted) {
    console.log(`TRY ${what}: flushes ${flushes.join(' ')}; visits a flush ${visits.join(' ')}`)
    flushes.forEach((n, k) => {
      const most = FACES_ALONE[what][k]
      assert.ok(n <= most, `${what}, step ${k}: ${n} flushes, ${most} counting faces alone`)
    })
  }
})
