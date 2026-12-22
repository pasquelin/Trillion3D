// The penumbra a sun's disk spreads its shadow by where it traces no ray (`penumbraWgsl.ts`), its shipped WGSL run in
// JavaScript (`shaderRun.fixture.ts`) over a 32 × 32 target of a flat wall facing a perspective camera of a quarter turn: a
// hard edge the filtered read drew becomes a penumbra centred on it, as wide across the light as the occluder's distance
// times the tangent of the sun's angular radius, hard at the contact, wider across an oblique light, and kept to the
// receiver's own surface; the occluder's distance is read past the suns' layers, each sun's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../../math/src/sequence/lists.ts'
import { EDGE, penumbraOf, softened } from './penumbra.fixture.ts'

test('a hard edge spreads into a penumbra centred on it, its half width the occluder’s distance times the sun’s tangent', () => {
  // 25 × 0.1 = 2.5 across the light, four pixels of the wall.
  const shares = penumbraOf({}).row(4, 28)
  for (let i = 1; i < shares.length; i++)
    assert.ok(shares[i]! >= shares[i - 1]! - 1e-12, `column ${4 + i}: ${shares}`)
  const at = (x: number) => shares[x - 4]!
  assert.ok(at(11) < 0.02 && at(4) === 0, `deep in umbra: ${shares}`)
  assert.equal(at(20), 1, 'past the penumbra, the light whole')
  assert.ok(at(EDGE - 1) < 0.5 && at(EDGE) > 0.5, `the half at the edge: ${shares}`)
  assert.ok(Math.abs(at(EDGE - 1) + at(EDGE) - 1) < 0.15, `centred: ${at(EDGE - 1)}, ${at(EDGE)}`)
  const width = softened(shares)
  assert.ok(width >= 5 && width <= 8, `about 2 × 4 pixels soft: ${width} (${shares})`)
})

test('at the contact the edge stays as the filtered read drew it: a penumbra under half a pixel is none', () => {
  const contact = penumbraOf({ distance: (x) => (x < EDGE ? 0.5 : -1) }).row(10, 22)
  assert.deepEqual(contact, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('a sun of no disk, and the copy pass, leave every share as it is', () => {
  const sharp = penumbraOf({ suns: [[0, 0, 1, 0]] }).row(10, 22)
  assert.deepEqual(sharp, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
  // The copy's parameters but its own flag are the filter's, whose tiles it runs over.
  const copied = penumbraOf({ copy: true }).row(10, 22)
  assert.deepEqual(copied, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

test('the penumbra keeps to the receiver’s surface: a shadow on a farther wall does not spread onto the near one', () => {
  const walls = penumbraOf({ wall: (x) => (x < EDGE ? 20 : 10) })
  const [far, near] = walls.row(EDGE - 1, EDGE)
  assert.ok(near! > 0.999, `the near wall stays lit: ${near}`)
  assert.ok(far! < 0.001, `the far wall stays in umbra: ${far}`)
})

test('each sun reads its own occluder’s distance, past the suns’ layers', () => {
  // Sun 0 has no disk and an occluder at the contact; sun 1 a disk and an occluder 25 away.
  const two = penumbraOf({
    suns: [
      [0, 0, 1, 0],
      [0, 0, 1, 0.1],
    ],
    distance: (x, _y, sun) => (x < EDGE ? (sun ? 25 : 0.5) : -1),
  })
  const [shadow, lit] = two.row(EDGE - 1, EDGE, 1)
  assert.ok(shadow! > 0.02 && lit! < 0.98, `sun 1 spread: ${shadow}, ${lit}`)
  assert.deepEqual(two.row(EDGE - 1, EDGE, 0), [0, 1], 'sun 0 kept')
})

// Pixel 16 lit between a shadow 2 pixels left of it (occluder 10 away: a penumbra of 1, under the 1.25 to it) and one 6
// pixels right (occluder 30 away: 3, under the 3.75 to it): neither reaches it, and it keeps the light whole. Were their
// distances averaged regardless, their mean would spread a disk over the near shadow.
test('a shadowed pixel whose own penumbra cannot reach a pixel does not widen the pixel’s', () => {
  const both = penumbraOf({
    share: (x) => (x <= 14 || x >= 22 ? 0 : 1),
    distance: (x) => (x <= 14 ? 10 : x >= 22 ? 30 : -1),
  })
  assert.equal(both.row(16, 16)[0], 1)
})

test('a lit pixel near no shadowed one, and a share the projection never shadowed, are left as they are', () => {
  const lit = penumbraOf({ share: () => 1, distance: () => -1 }).row(10, 22)
  assert.ok(lit.every((v) => v === 1))
  // A shadow laid after the projection, with no occluder's distance: kept as it was laid.
  const laid = penumbraOf({ distance: () => -1 }).row(10, 22)
  assert.deepEqual(laid, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1])
})

// The pass's time follows its reads: a search of 17 taps and a filter of 32 at most, whatever the penumbra's width.
test('a pixel reads at most four textures at each of the search’s 17 pixels and of the filter’s taps', () => {
  const size = 128
  const pixel = 20 / size
  const readsOf = (radius: number) => {
    const { at, reads } = penumbraOf({
      share: (x) => (x < 64 ? 0 : 1),
      distance: (x) => (x < 64 ? (radius * pixel) / 0.1 : -1),
      size,
    })
    return Array.from({ length: 41 }, (_, i) => {
      reads.count = 0
      at(44 + i, 66)
      return reads.count
    })
  }
  // The pixel's own three; a tap near the border between two pixels reads both, about one in five.
  for (const [radius, taps] of [
    [4, 16],
    [12, 24],
    [16, 32],
    [32, 32],
  ] as const) {
    const most = 3 + 4 * 17 + 4 * 1.35 * taps
    assert.ok(maxOf(readsOf(radius)) <= most, `${radius}: ${readsOf(radius)}`)
  }
})
