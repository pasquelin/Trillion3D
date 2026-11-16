// One ray's read of the radiance cache: the radiance the probes hold along it, weighed by their shares alone.

import test from 'node:test'
import assert from 'node:assert/strict'
import { cacheScene } from './cacheRead.fixture.ts'
import { GOLDEN_ANGLE } from '../../../../math/src/constants.ts'

/** `count` directions spread over the whole sphere. */
const sphere = (count: number) =>
  Array.from({ length: count }, (_, k) => {
    const z = 1 - (2 * (k + 0.5)) / count
    const r = Math.sqrt(1 - z * z)
    return [r * Math.cos(k * GOLDEN_ANGLE), r * Math.sin(k * GOLDEN_ANGLE), z]
  })

const ALL = Array<boolean>(8).fill(true)

/** The share of the probe at corner `k` of the point `(0.3, 0.4, 0.2)` between the eight on the whole metres round it. */
const share = (k: number) =>
  (k & 1 ? 0.3 : 0.7) * ((k >> 1) & 1 ? 0.4 : 0.6) * ((k >> 2) & 1 ? 0.2 : 0.8)

test('a point between probes in an even light reads it whole along every ray, whichever way it gathers them', () => {
  for (const scope of ['workgroup', 'private'] as const) {
    const even = cacheScene(ALL, 1, 0, scope, 1, () => 1)
    for (const d of sphere(64)) {
      const seen = even.run(0, 16, false, 0, d).sample.radiance[0]!
      assert.ok(Math.abs(seen - 1) < 1e-6, `${scope}, along ${d.map((c) => c.toFixed(2))}: ${seen}`)
    }
  }
  // A floor keeps the probes above it, read in its plane: the even light is still whole along every ray of its side.
  const floor = cacheScene(ALL, 1, 0, 'private', 1, () => 1)
  for (const d of sphere(64).filter((d) => d[2]! > 0)) {
    const seen = floor.run(0, 16, false, 0, d, [0, 0, 1]).sample.radiance[0]!
    assert.ok(
      Math.abs(seen - 1) < 1e-6,
      `the floor's, along ${d.map((c) => c.toFixed(2))}: ${seen}`,
    )
  }
})

test('probes that hold different light give a ray each its own radiance by its share, the same along every ray', () => {
  // The probe at corner k holds k + 1 every way: the read is the trilinear mean of the eight, 2.9, whatever the ray.
  const expected = Array.from({ length: 8 }, (_, k) => share(k) * (k + 1)).reduce((a, b) => a + b)
  assert.ok(Math.abs(expected - 2.9) < 1e-9)
  const lit = cacheScene(ALL, 1, 0, 'private')
  for (const d of sphere(64)) {
    const seen = lit.run(0, 16, false, 0, d).sample.radiance[0]!
    assert.ok(Math.abs(seen - expected) < 1e-5, `along ${d.map((c) => c.toFixed(2))}: ${seen}`)
  }
})
