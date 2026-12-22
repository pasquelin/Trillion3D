// The penumbras gathered over cells (`penumbraWgsl.ts`, `penumbraBandsWgsl.ts`) at every width: the exact share where a band ends and the
// next begins (no step between them: `penumbraWidens.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { litShare, mean } from './penumbra.fixture.ts'
import { MIDDLE, away, drawn, across } from './penumbraCells.fixture.ts'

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
