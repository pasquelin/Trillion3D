// The penumbras gathered over cells (`penumbraWgsl.ts`, `penumbraCellsWgsl.ts`) where taps spread over the reach missed what lay between
// them: an occluder far behind an edge, a light that grazes the surface, a post thinner than their spacing; the exact share at the widths a
// band ends at; and what a pixel reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { maxOf } from '../../../../../../math/src/sequence/lists.ts'
import { litShare, mean, penumbraOf, type World } from './penumbra.fixture.ts'
import { BANDS } from './penumbraTiles.fixture.ts'

const SIZE = 96
const MIDDLE = SIZE / 2
/** A pixel of the wall, ten away from the eye. */
const PIXEL = 20 / SIZE
const within = (v: number) => Math.max(0, Math.min(1, v))
/** The occluder's distance whose penumbra is of `radius` pixels under a sun of tangent 0.1 that faces the wall. */
const away = (radius: number) => (radius * PIXEL) / 0.1
/** A shadow's edge drawn by the filtered read: a pixel and a half wide, at the signed distance `d` of the pixel's centre. */
const drawn = (d: number) => within(d / 1.5 + 0.5)
const across = (world: World, from: number, to: number) => {
  const { at } = penumbraOf({ size: SIZE, ...world })
  return Array.from({ length: to - from + 1 }, (_, i) => 255 * at(from + i, MIDDLE))
}
const steps = (row: number[]) => row.slice(1).map((v, i) => Math.abs(v - row[i]!))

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

test('a straight edge’s penumbra is the exact one at every width, on both sides of the borders between the bands', () => {
  for (const [radius, most] of [
    ...[[2, 5], [3, 3], [3.9, 2], [4.1, 2], [6, 2], [7.9, 2]], // prettier-ignore
    ...[[8.2, 2], [12, 2], [15.8, 2], [16.4, 2], [24, 2], [30, 2]], // prettier-ignore
  ] as [number, number][]) {
    const errors = [0, 0.7, 1.3].flatMap((turn) => {
      const side = (x: number, y: number) =>
        (x + 0.5 - MIDDLE - 0.4) * Math.cos(turn) + (y + 0.5 - MIDDLE) * Math.sin(turn)
      const share = (x: number, y: number) => drawn(side(x, y))
      const distance = (x: number, y: number) => (share(x, y) < 1 ? away(radius) : -1)
      const reach = Math.ceil(radius)
      return across({ share, distance }, MIDDLE - reach, MIDDLE + reach).map((v, i) =>
        Math.abs(v - 255 * litShare(side(MIDDLE - reach + i, MIDDLE), radius)),
      )
    })
    assert.ok(mean(errors) < most, `${radius} pixels: ${mean(errors)}`)
  }
})

test('a penumbra that widens by a hundredth moves no share by two 255ths, from a band to the next as within one', () => {
  for (const radius of [3.8, 7.6, 15.4, 24]) {
    let last: number[] | undefined
    for (let k = 0; k < 5; k++) {
      const share = (x: number) => drawn(x + 0.5 - MIDDLE)
      const distance = (x: number) => (share(x) < 1 ? away(radius * 1.01 ** k) : -1)
      const row = across({ share, distance }, MIDDLE - 10, MIDDLE + 10)
      row.forEach((v, i) => {
        const moved = Math.abs(v - (last?.[i] ?? v))
        assert.ok(moved < 2, `${radius} pixels, ${k} hundredths, column ${i - 10}: ${moved}`)
      })
      last = row
    }
  }
})

test('the bands part every penumbra among them whole, and a tile’s words keep no reach short', () => {
  for (let reach = 0.5; reach < 60; reach *= 1.013) {
    const parts = [0, 1, 2, 3].map((band) => BANDS.pnBandPart(reach, band))
    assert.ok(Math.abs(parts.reduce((a, b) => a + b) - 1) < 1e-9, `${reach}: ${parts}`)
    parts.forEach((part, band) => {
      if (part === 0) return
      const kept = BANDS.pnStepReach(BANDS.pnReachStep(reach, band), band)
      assert.ok(kept >= Math.min(reach, 32) - 1e-9, `${reach} in band ${band}: ${kept}`)
    })
  }
})

// The taps read a hundred texels a pixel; the group reads those about its tile once for its 64 pixels.
test('a pixel by an edge reads some twenty texels, the reduction of the tiles about it counted', () => {
  for (const radius of [1.5, 3, 6, 12, 24, 30]) {
    const share = (x: number) => drawn(x + 0.5 - MIDDLE)
    const distance = (x: number) => (share(x) < 1 ? away(radius) : -1)
    const reads = penumbraOf({ size: SIZE, share, distance }).readsAPixel()
    assert.ok(reads < 20, `${radius} pixels: ${reads}`)
  }
})

// Each pixel walked the whole square of cells of every band twice: up to 890 turns in a tile four bands reach.
test('a pixel walks the cells of its own ellipses alone, in a tile every band reaches too', () => {
  // Bars of shadow four pixels wide, their occluders farther from a pair of rows to the next.
  const reaches = [3, 6, 12, 28]
  const share = (x: number) => (x % 8 < 4 ? 0 : 1)
  const distance = (x: number, y: number) => (share(x) < 1 ? away(reaches[(y >> 1) % 4]!) : -1)
  const mixed = penumbraOf({ size: SIZE, share, distance })
  assert.equal(BANDS.pnFlagBands(mixed.flags[6 * 12 + 6]!, 0), 15)
  const turns = (at: (x: number, y: number) => number) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map((k) => at(MIDDLE + k, MIDDLE + ((3 * k) % 8)))
  assert.ok(maxOf(turns(mixed.turnsAt)) < 320, `${turns(mixed.turnsAt)}`)
  for (const radius of [3, 6, 12, 28]) {
    const shade = (x: number) => drawn(x + 0.5 - MIDDLE)
    const one = penumbraOf({
      ...{ size: SIZE, share: shade },
      distance: (x) => (shade(x) < 1 ? away(radius) : -1),
    })
    const each = turns(one.turnsAt)
    assert.ok(maxOf(each) < 160, `${radius} pixels: ${each}`)
  }
})
