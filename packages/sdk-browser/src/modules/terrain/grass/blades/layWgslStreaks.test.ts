// The laid blades of the fine grass (`layWgsl.ts`, `grassLaidBlade`): streaks along the push, a tone
// each and a sheen across, the same wherever the eye stands, ragged at the push's rim, never a NaN.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LAY_TILE } from './layWgsl.ts'
import {
  type V2,
  type V4,
  cutsOf,
  lay,
  laidAt,
  bladeOf,
  points,
  mean,
  spread,
} from './layWgsl.fixture.ts'

test('laid, the fine grass shows its blades: streaks along the push, a tone each, a sheen across, its mean the even laid grass', () => {
  const size = bladeOf(0.001),
    [width, length, variation] = size
  // Drawn along each of its directions (`LAY_ANGLES` a turn), the streaks follow the push.
  for (const angle of [0, (5 / 64) * 2 * Math.PI, (41 / 64) * 2 * Math.PI]) {
    const dir: V2 = [Math.cos(angle), Math.sin(angle)],
      across: V2 = [-dir[1], dir[0]]
    const at = (q: V2, along: number, side: number): V2 => [
      q[0] + dir[0] * along + across[0] * side,
      q[1] + dir[1] * along + across[1] * side,
    ]
    let alongSame = 0,
      acrossSame = 0
    const tones: number[] = [],
      sheens: number[] = []
    for (const q of points(400)) {
      const here = laidAt(q, dir, size, 1)
      tones.push(here[0])
      sheens.push(here[1])
      assert.equal(here[2], 1, 'a full bend lays every blade')
      // A step along the push a tenth of a blade's length stays on its blade, mostly; one across
      // two blades' width is another blade, mostly.
      const same = (p: V2) => Math.abs(laidAt(p, dir, size, 1)[0] - here[0]) < 1e-3 * variation
      if (same(at(q, length / 10, 0))) alongSame++
      if (same(at(q, 0, 2 * width))) acrossSame++
    }
    assert.ok(alongSame > 280, `along the push, the same blade ${alongSame}/400 at ${angle}`)
    assert.ok(acrossSame < 100, `across it, another ${acrossSame}/400 at ${angle}`)
    assert.ok(spread(tones) > 0.4 * variation, `a tone each, ${spread(tones)}`)
    assert.ok(Math.abs(mean(tones)) < 0.1 * variation, `even on average, ${mean(tones)}`)
    assert.ok(spread(sheens) > 0.1, `a sheen across each blade, ${spread(sheens)}`)
    assert.ok(
      Math.abs(mean(sheens) - 1) < 0.05,
      `the laid grass’s light on average, ${mean(sheens)}`,
    )
  }
})

test('between two of its directions the streaks still run along the push, far more alike along it than across', () => {
  const size = bladeOf(0.001),
    [width, length] = size
  for (const angle of [0.65, 2.4, -1.3]) {
    const dir: V2 = [Math.cos(angle), Math.sin(angle)]
    let along = 0,
      across = 0
    for (const q of points(400)) {
      const here = laidAt(q, dir, size, 1)[0]
      const tone = (a: number, s: number) =>
        laidAt([q[0] + dir[0] * a - dir[1] * s, q[1] + dir[1] * a + dir[0] * s], dir, size, 1)[0]
      along += Math.abs(tone(length / 10, 0) - here)
      across += Math.abs(tone(0, 2 * width) - here)
    }
    assert.ok(along < 0.5 * across, `along ${along}, across ${across} at ${angle}`)
  }
})

test('the laid grass is the same wherever the eye stands, ragged at the push’s rim, even where a blade is under a pixel', () => {
  const dir: V2 = [0.6, 0.8]
  for (const q of points(50)) {
    // Its place alone says it: read twice, read in another order, the same.
    assert.deepEqual(laidAt(q, dir, bladeOf(0.001), 0.4), laidAt(q, dir, bladeOf(0.001), 0.4))
    assert.equal(laidAt(q, dir, bladeOf(0.001), 0)[2], 0, 'no bend lays none')
    // Seen from another tile than the origin's — an eye elsewhere —, the same blades.
    const size = bladeOf(0.001),
      here = laidAt(q, dir, size, 0.4)
    Object.assign(lay, cutsOf([-3, 7], [size[0], size[1]]))
    const there = laidAt([q[0] + 3 * LAY_TILE, q[1] - 7 * LAY_TILE], dir, size, 0.4)
    Object.assign(lay, cutsOf([0, 0], [1, 1]))
    for (let c = 0; c < 4; c++)
      assert.ok(Math.abs(there[c]! - here[c]!) < 1e-9, `${there} ≠ ${here}`)
  }
  // At the rim, where the push bends the blades a little, some lie and some stand.
  const liesAt = (b: number) => points(400).map((q) => laidAt(q, dir, bladeOf(0.001), b)[2])
  const some = liesAt(0.3).filter((v) => v > 0).length
  assert.ok(some > 40 && some < 360, `${some}/400 laid at the rim`)
  let before = 0
  for (const b of [0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    const now = mean(liesAt(b))
    assert.ok(now > before, `laid more as the bend grows: ${now} at ${b}`)
    before = now
  }
  // A pixel wider than a tuft of blades sees their mean: no tone, no sheen, the bend itself.
  for (const q of points(50))
    for (const b of [0.2, 0.7]) {
      const far = laidAt(q, dir, bladeOf(1), b)
      assert.deepEqual([far[0], far[1]], [0, 1], 'their mean')
      assert.ok(Math.abs(far[2] - b) < 1e-6, 'the bend itself')
    }
  // Seen ever wider, the streaks fade out smoothly: no step a pixel could flicker on.
  const q = points(1)[0]!
  let was = laidAt(q, dir, bladeOf(0), 1)[1]
  for (let fp = 0.00025; fp <= 0.05; fp += 0.00025) {
    const now = laidAt(q, dir, bladeOf(fp), 1)[1]
    assert.ok(Math.abs(now - was) < 0.05, `${was} → ${now} at ${fp} m a pixel`)
    was = now
  }
})

test('a blade of no width or no length lays the even laid grass, never a NaN', () => {
  const dir: V2 = [0.6, 0.8]
  for (const size of [
    [0, 0.3, 0.2, 0.001],
    [0.006, 0, 0.2, 0.001],
    [0, 0, 0.2, 0],
  ] as V4[])
    for (const q of points(20))
      for (const b of [0.3, 1]) {
        const laid = laidAt(q, dir, size, b)
        assert.ok(
          laid.every((v) => Number.isFinite(v)),
          `${laid} at ${size}`,
        )
        assert.deepEqual([laid[0], laid[1]], [0, 1], 'their mean')
        assert.ok(Math.abs(laid[2] - b) < 1e-6, 'the bend itself')
      }
})

test('at the rim, the tufts seen one by one lie on average by the bend itself, as a pixel wider than a tuft sees it: no ring where the pixel widens', () => {
  // Over 8 m, some ten thousand tufts: their mean is the bend's, not a few tufts' chance.
  const dir: V2 = [0.6, 0.8],
    at = points(4000, 8)
  for (const b of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const near = mean(at.map((q) => laidAt(q, dir, bladeOf(0), b)[2]))
    assert.ok(Math.abs(near - b) < 0.03, `seen near, laid by ${near} on average at ${b}`)
  }
})
