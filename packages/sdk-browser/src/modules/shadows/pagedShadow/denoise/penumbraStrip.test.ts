// A strip of five pixels before a far wall, a shadow's edge across it (`penumbraWgsl.ts`): the disk's taps fall off it but for a few,
// and its penumbra must be nearer the exact one than the filter before drew it, wherever it stands and whichever way it runs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { litShare, mean, penumbraOf } from './penumbra.fixture.ts'

const SIZE = 128
const MIDDLE = SIZE / 2
const PIXEL = 20 / SIZE
const WIDE = 5

/** The mean error, in 255ths, over the strip whose first column, or row, is `from`, under a penumbra of `radius` pixels. */
function stripError(radius: number, from: number, upright: boolean, before: boolean) {
  const along = (x: number, y: number) => (upright ? y : x)
  const on = (x: number, y: number) => {
    const place = (upright ? x : y) - from
    return place >= 0 && place < WIDE
  }
  const share = (x: number, y: number) =>
    on(x, y) ? Math.max(0, Math.min(1, (along(x, y) + 0.5 - MIDDLE) / 1.5 + 0.5)) : 1
  const { at } = penumbraOf({
    share,
    distance: (x, y) => (share(x, y) < 1 ? (radius * PIXEL) / 0.1 : -1),
    wall: (x, y) => (on(x, y) ? 10 : 40),
    size: SIZE,
    before,
  })
  const errors: number[] = []
  for (let i = 0; i < WIDE; i++)
    for (let j = -8; j <= 8; j++) {
      const place = MIDDLE + Math.round((j / 8) * radius)
      const lit = upright ? at(from + i, place) : at(place, from + i)
      errors.push(255 * Math.abs(lit - litShare(place + 0.5 - MIDDLE, radius)))
    }
  return mean(errors)
}

for (const radius of [6, 12, 18, 24])
  test(`on a strip of five pixels, a penumbra of ${radius} pixels is nearer the exact one than before`, () => {
    for (const upright of [true, false]) {
      const [now, before] = [false, true].map((old) =>
        mean([60, 61, 62, 63, 65].map((from) => stripError(radius, from, upright, old))),
      )
      assert.ok(now! < before!, `${upright ? 'upright' : 'lying'}: ${now}, ${before} before`)
      assert.ok(now! < 32, `${upright ? 'upright' : 'lying'}: ${now}`)
    }
  })
