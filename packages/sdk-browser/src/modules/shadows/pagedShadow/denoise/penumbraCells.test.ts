// The penumbras gathered over cells (`penumbraWgsl.ts`, `penumbraCellsWgsl.ts`) where taps spread over the reach missed what lay between
// them: an occluder far behind an edge, a light that grazes the surface, a post thinner than their spacing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { maxOf } from '../../../../../../math/src/sequence/lists.ts'
import { litShare, penumbraOf, type World } from './penumbra.fixture.ts'
import { SIZE, MIDDLE, away, drawn, across, steps } from './penumbraCells.fixture.ts'

// Taps spread over the reach of the tile lost the near occluder's edge as a farther one came within that reach: 48 255ths at once.
test('an occluder thirty pixels of penumbra behind an edge of three moves its shares by no more than its own shadow does', () => {
  let last: { row: number[]; exact: number[] } | undefined
  for (let far = 60; far > 44; far--) {
    const share = (x: number) => Math.min(drawn(x + 0.5 - 20), drawn(far - x - 0.5))
    const distance = (x: number) => (share(x) < 1 ? away(x < 30 ? 3 : 30) : -1)
    const row = across({ share, distance }, 15, 26)
    const exact = row.map((_, i) => 255 * litShare(far - 15 - i - 0.5, 30))
    row.forEach((v, i) => {
      if (!last) return
      const beyond = Math.abs(v - last.row[i]!) - Math.abs(exact[i]! - last.exact[i]!)
      assert.ok(beyond < 2, `column ${15 + i}, the far shadow at ${far}: ${beyond}`)
    })
    last = { row, exact }
  }
})

// The long axis held to the reach narrowed the short one with it, 20 pixels to 8, and the search ended in the shadow's midst.
test('under a light that grazes the wall no share steps by twice the exact’s, each axis of the ellipse held to the reach apart', () => {
  // The cosine 0.26: an ellipse of 20 pixels by 77, of which the reach holds 32.
  const light = unit([Math.tan(Math.acos(0.26)), 0, 1] as Vec3)
  const [short, long] = [20, 32]
  for (const turn of [0, 0.5, 1, 1.3, Math.PI / 2]) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const side = (x: number, y: number) => (x + 0.5 - MIDDLE) * c + (y + 0.5 - MIDDLE) * s
    const share = (x: number, y: number) => drawn(side(x, y))
    const distance = (x: number, y: number) => (share(x, y) < 1 ? away(short) : -1)
    const world = { share, distance, suns: [[...light, 0.1]] as World['suns'] }
    const { at } = penumbraOf({ size: SIZE, ...world })
    const row = Array.from({ length: 64 }, (_, i) => {
      const place = i - 32
      return 255 * at(MIDDLE + Math.round(place * c), MIDDLE + Math.round(place * s))
    })
    const half = Math.hypot(long * c, short * s)
    const exact = Array.from({ length: 64 }, (_, i) => {
      const place = i - 32
      const [x, y] = [MIDDLE + Math.round(place * c), MIDDLE + Math.round(place * s)]
      return 255 * litShare(side(x, y), half)
    })
    const [most, held] = [maxOf(steps(row)), maxOf(steps(exact))]
    assert.ok(most < 2 * held, `turned ${turn}: ${most} against ${held}`)
  }
})

// Sixteen taps over a disk of 32 pixels: some met the post, their neighbours none, and its shadow was drawn in stripes.
test('the shadow of a post of two pixels is within ten 255ths of the exact one, whatever the penumbra’s width', () => {
  for (const radius of [8, 16, 28])
    for (const left of [48, 48.5, 49, 50, 51.3]) {
      const share = (x: number) => 1 - Math.max(0, Math.min(x + 1, left + 2) - Math.max(x, left))
      const distance = (x: number) => (share(x) < 1 ? away(radius) : -1)
      const from = Math.round(left) - radius
      across({ share, distance }, from, from + 2 * radius).forEach((v, i) => {
        const d = from + i + 0.5
        const exact = 255 * (1 - litShare(left + 2 - d, radius) + litShare(left - d, radius))
        assert.ok(Math.abs(v - exact) <= 10, `${radius} pixels, column ${from + i}: ${v}, ${exact}`)
      })
    }
})
