// The pixels the GPU proofs and their readings read and write: an RGBA image's colour at a pixel, an
// image of opaque pixels, and a linear light as the display writes it.
import assert from 'node:assert/strict'
import { linearToSrgb8 } from '../../packages/math/src/color/color.ts'

/** The three colour channels of pixel (`x`, `y`) of the RGBA bytes `body`, `width` pixels a row. */
export const rgbAt = (body: Uint8Array, width: number, x: number, y: number) => [
  ...body.subarray((y * width + x) * 4, (y * width + x) * 4 + 3),
]

/** RGBA bytes of `pixels`, each `[r, g, b]`, opaque. */
export const opaque = (...pixels: readonly (readonly number[])[]) =>
  Uint8Array.from(pixels.flatMap((rgb) => [...rgb, 255]))

/** What linear light `rgb` shows at `exposure` with no tone curve: held to one, sRGB-encoded. */
export const shownAt = (rgb: readonly number[], exposure: number) =>
  rgb.map((x) => linearToSrgb8(x * exposure))

/** Asserts each channel of `got` lies within two levels of `want`'s. */
export const assertNear = (got: number[], want: number[], what: string) =>
  assert.ok(
    got.every((value, c) => Math.abs(value - want[c]!) <= 2),
    `${what}: ${got}, not ${want}`,
  )
