// The penumbras gathered over cells (`penumbraWgsl.ts`, `penumbraBandsWgsl.ts`) at every width: the exact share where a band ends and the
// next begins, and no step between them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { litShare, mean } from './penumbra.fixture.ts'
import { MIDDLE, away, drawn, across } from './penumbraCells.fixture.ts'
import { BANDS } from './penumbraTiles.fixture.ts'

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
