// What the proofs of thin water read of a world's canvas (`Shown`, `waterTargetSizePage.ts`): a pixel, and where a bar begins.
import assert from 'node:assert/strict'
import { srgbToLinear } from '../../../packages/math/src/color/color.ts'
import { minOf } from '../../../packages/math/src/sequence/lists.ts'
import { rgbAt } from '../rgba.fixture.ts'
import type { Shown } from './waterTargetSizePage.ts'

/** The pixel of `shown` at (`x`, `y`), from its top left corner. */
export function pixelOf({ pixels, canvas }: Shown, x: number, y: number) {
  const [width, height] = canvas!
  return rgbAt(Uint8Array.from(pixels!), width!, x, height! - 1 - y)
}

/** Where the light of the line of pixels `at(0)`, `at(1)`…, `count` of them, first falls halfway from what it starts at to
 *  its least, in pixels and fractions of one: a bar's near edge, the same under a fog that adds its own light. */
export function edgeOf(at: (k: number) => number[], count: number) {
  const green = Array.from({ length: count }, (_, k) => srgbToLinear(at(k)[1]! / 255)),
    half = (green[0]! + minOf(green)) / 2
  assert.ok(half < 0.95 * green[0]!, 'the bar is darker than the floor')
  const k = green.findIndex((value) => value < half)
  assert.ok(k > 0, 'the bar is seen')
  return k - (half - green[k]!) / (green[k - 1]! - green[k]!)
}
