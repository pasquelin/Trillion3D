// The blades sown with no memory (`seedWgsl.ts`, its twin `seed.ts`): a nested lattice — a blade of
// level k is one of level k − 1, at the same place —, rings of leaves as many wherever the eye
// stands, the same blades at the same places and sizes from any eye, thinned by their own hashes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { BLADE_TILE } from './seedWgsl.ts'
import {
  bladeCarried,
  bladeCell,
  bladeChild,
  bladeKey,
  bladeLeaf,
  bladeTileThreads,
  ringRadius,
  ringSlot,
  type BladeSeed,
} from './seed.ts'
import { variety, groundNear, valuesAt, leaves, keptBlades } from './seed.fixture.ts'

test('a blade of level k is one of level k − 1, at the same place: the nested lattice', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  for (let n = 0; n < 4000; n++) {
    const k = 1 + (n % 6),
      x = ((n * 7919) % 2001) - 1000,
      z = ((n * 104729) % 1999) - 999
    const [cx, cz] = bladeChild(uni, x, z, k)
    const child: [number, number] = [2 * x + cx, 2 * z + cz]
    assert.deepEqual(bladeCell(uni, x, z, k), bladeCell(uni, ...child, k - 1))
    assert.ok(bladeCarried(uni, ...child, k - 1), 'the chosen child knows its parent carries it')
    for (let other = 0; other < 4; other++) {
      const o: [number, number] = [2 * x + (other & 1), 2 * z + (other >> 1)]
      if (o[0] !== child[0] || o[1] !== child[1]) assert.ok(!bladeCarried(uni, ...o, k - 1))
    }
  }
})

test('the rings are a partition: each blade is found in one leaf at most, every leaf within the tiles the first pass walks', () => {
  const uni = valuesAt(variety({ endCullDistance: 100 }), [40, 5, 40])
  assert.ok(uni.rings >= 3, `${uni.rings} rings`)
  const seen = new Set<string>()
  for (const [x, z, k] of leaves(uni)) {
    const id = bladeKey(uni, x, z, k)
    assert.ok(!seen.has(id), `blade ${id} twice`)
    seen.add(id)
  }
  // A brute-force walk of each level over a square well past the tiles finds no leaf outside them.
  for (let k = -uni.fine; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!,
      side = uni.tileSide * BLADE_TILE,
      pad = 24
    for (let z = oz - pad; z < oz + side + pad; z++)
      for (let x = ox - pad; x < ox + side + pad; x++) {
        const inside = x >= ox && z >= oz && x < ox + side && z < oz + side
        if (!inside) assert.ok(!bladeLeaf(uni, x, z, k), `leaf ${x}, ${z} of level ${k} outside`)
      }
  }
})

test('the cells evaluated are as many wherever the eye stands and however fast it goes', () => {
  const blades = variety({ endCullDistance: 100 })
  const counts: number[] = [],
    threads = new Set<number>()
  for (const eye of [
    [40, 1.7, 40],
    [40.37, 1.7, 39.11],
    [-913.2, 1.7, 2711.9],
    [12345.6, 1.7, -777.7],
    [3.3, 1.7, 3.3],
  ] as [number, number, number][]) {
    const uni = valuesAt(blades, eye)
    threads.add(bladeTileThreads(uni))
    counts.push(leaves(uni).length)
    // No memory: the same eye after any other gives the same values.
    assert.deepEqual(valuesAt(blades, eye), uni)
  }
  assert.equal(threads.size, 1, 'the first pass runs as many threads from any eye')
  const least = minOf(counts),
    most = maxOf(counts)
  assert.ok(most / least < 1.02, `leaves ${counts.join(', ')}`)
})

test('an eye crossing a ring keeps every blade at its place and size, the same ones thinned first', () => {
  // Dense enough for blades to thin within the terrain (cell 0.2 m, first ring 16 m).
  const blades = variety({ endCullDistance: 60, startCullDistance: 40 })
  const ground = groundNear(96, 96)
  const steps: Map<string, BladeSeed>[] = []
  const uni0 = valuesAt(blades, [60, 3, 96])
  const boundary = ringRadius(uni0, 0)
  // The eye walks 4 m in 0.25 m steps, the blades on a strip across ring 0's edge watched.
  const strip = (s: BladeSeed) =>
    Math.abs(s.root[2] - 96) < 3 && s.root[0] > 60 + boundary - 6 && s.root[0] < 60 + boundary + 6
  for (let step = 0; step <= 16; step++) {
    const uni = valuesAt(blades, [60 - 0.25 * step, 3, 96])
    steps.push(keptBlades(uni, ground, strip))
  }
  const all = new Map<string, BladeSeed>()
  let back = 0,
    kept = 0
  for (const [id] of steps[0]!) {
    let gone = false
    for (const step of steps) {
      const s = step.get(id)
      if (!s) {
        gone = true
        continue
      }
      if (gone) back++
    }
  }
  for (const step of steps)
    for (const [id, s] of step) {
      kept++
      const first = all.get(id)
      if (!first) all.set(id, s)
      else {
        assert.deepEqual(s.root, first.root, `blade ${id} moved`)
        assert.equal(s.height, first.height, `blade ${id} grew`)
        assert.equal(s.width, first.width)
        assert.equal(s.packed, first.packed)
      }
    }
  assert.ok(all.size > 200, `${all.size} blades watched`)
  // Moving away, a blade let go never comes back but at a cell's width of a ring's edge.
  assert.ok(back <= 0.01 * all.size, `${back} of ${all.size} came back (${kept} kept in all)`)
})

test("a blade's height and width never move with the distance: only how many are kept does", () => {
  const blades = variety({ endCullDistance: 200, startCullDistance: 150 })
  const ground = groundNear(96, 96)
  const near = keptBlades(valuesAt(blades, [90, 3, 96]), ground)
  const far = keptBlades(valuesAt(blades, [30, 3, 96]), ground)
  let both = 0
  for (const [id, s] of far) {
    const t = near.get(id)
    if (!t) continue
    both++
    assert.equal(s.height, t.height)
    assert.equal(s.width, t.width)
    assert.equal(s.packed, t.packed)
  }
  assert.ok(both > 1000, `${both} blades seen from both`)
})
