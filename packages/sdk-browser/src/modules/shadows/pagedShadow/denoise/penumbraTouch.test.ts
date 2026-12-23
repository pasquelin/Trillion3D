// Two shadows that touch, a far occluder's and a near one's (`penumbraWgsl.ts`): the near one's hard shadow, seen from the wide
// penumbra of the other, is no light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { penumbraOf } from './penumbra.fixture.ts'

const SIZE = 128
const MIDDLE = SIZE / 2
const PIXEL = 20 / SIZE

/** The share of the disk, in 255ths, two sheets leave a point `s` pixels past the line their shadows meet at: one far, of a half
 *  width `far`, whose shadow ends there, the other near, `near`, whose shadow of `wide` pixels starts there. */
const pastSheets = (s: number, far: number, near: number, wide: number) => {
  let [lit, all] = [0, 0]
  for (let i = 0; i < 400; i++) {
    const u = (i + 0.5) / 200 - 1
    const chord = Math.sqrt(1 - u * u)
    all += chord
    if (s + u * far > 0 && !(s + u * near > 0 && s + u * near < wide)) lit += chord
  }
  return (255 * lit) / all
}

for (const [far, near] of [
  [30, 3],
  [12, 3],
  [24, 6],
  [8, 1],
] as const)
  test(`shadows of ${far} and ${near} pixels of penumbra that touch leave no light between them`, () => {
    const touching = (wide: number) =>
      penumbraOf({
        share: (x) => (x < MIDDLE + wide ? 0 : 1),
        distance: (x) => (x < MIDDLE + wide ? ((x < MIDDLE ? far : near) * PIXEL) / 0.1 : -1),
        size: SIZE,
      })
    const [endless, strip] = [touching(SIZE), touching(20)]
    for (let x = MIDDLE - far; x < MIDDLE + 14; x++) {
      const lit = 255 * endless.at(x, 66)
      assert.ok(lit < 1, `${x}: ${lit}`)
      // Past the near shadow's far side there is light: no more of it comes in than two separate sheets let through.
      const most = pastSheets(x + 0.5 - MIDDLE, far, near, 20)
      const past = 255 * strip.at(x, 66)
      assert.ok(past < most + 2, `${x}: ${past}, ${most} past two sheets`)
    }
  })
