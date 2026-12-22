// The shadow of a post thinner than the spacing of taps, gathered over cells (`penumbraWgsl.ts`, `penumbraCellsWgsl.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { litShare } from './penumbra.fixture.ts'
import { across, away } from './penumbraCells.fixture.ts'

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
