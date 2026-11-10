// The editor's float sky (`material.meshBasic({ sky: true, map: texture.data(floats, w, h, 'rgba32f') })`):
// its light past white reaches the exposure and the tone curve as it is — eight times white at an
// exposure of an eighth shows white, not an eighth of it —, the rows said by `writeRows` go up
// alone, the whole by `needsUpdate`, and a map of floats worn after one of bytes is read as floats.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/float-sky.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Image } from '../world/appendProof.ts'
import { EXPOSURE, LIGHT } from './floatSkyPage.ts'

type Images = Record<
  'given' | 'rows' | 'region' | 'whole' | 'curved' | 'uncurved' | 'wornBytes' | 'wornFloats',
  Image
>

const at = ({ body, w }: Image, x: number, y: number) => [
  ...body.subarray((y * w + x) * 4, (y * w + x) * 4 + 3),
]
/** The sky an eighth of the image from its first row of pixels, where the picture's first rows
 *  are seen, and as far from its last, where its last rows are. */
const first = (image: Image) => at(image, image.w >> 1, image.h >> 3)
const last = (image: Image) => at(image, image.w >> 1, image.h - 1 - (image.h >> 3))

/** Linear light `x` as the display writes it without a curve: held to one, then sRGB-encoded. */
function shown(x: number) {
  const v = Math.min(Math.max(x, 0), 1)
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
}
/** What light `rgb` of the floats shows at the floats' exposure. */
const seen = (rgb: readonly number[]) => rgb.map((x) => shown(x * EXPOSURE))
const near = (got: number[], want: number[], what: string) =>
  assert.ok(
    got.every((value, c) => Math.abs(value - want[c]!) <= 2),
    `${what}: ${got}, not ${want}`,
  )

test('the editor’s float sky passes white to the exposure and the curve, rewritten in place by rows and whole', async () => {
  const page = resolve(import.meta.dirname, 'floatSkyPage.ts')
  const result = (await runPageProof(page, 'floatSky')) as PageProofResult & { images: Images }
  assertSoundProof(result)
  const { images } = result
  const report = Object.entries(images).map(([name, image]) => [name, first(image), last(image)])
  console.log(JSON.stringify(report))
  const warm = seen(LIGHT.warm),
    green = seen(LIGHT.green),
    blue = seen(LIGHT.blue)
  near(first(images.given), warm, 'eight times white at an eighth shows white')
  near(last(images.given), warm, 'all over')
  near(first(images.rows), green, 'the rows said go up')
  near(last(images.rows), warm, 'the others stay')
  near(first(images.region), blue, 'the rows said go up again')
  near(last(images.region), warm, 'alone: rows changed and not said stay as they were sent')
  near(first(images.whole), blue, 'the whole goes up')
  near(last(images.whole), green, 'the whole goes up')
  // Sixteen times white under the curve is brighter than white: no clip before it.
  const [bright, plain] = [first(images.curved), last(images.curved)]
  assert.ok(
    bright.every((value, c) => value > plain[c]! + 16),
    `sixteen times white under the curve, ${bright}, above white, ${plain}`,
  )
  assert.deepEqual(
    [first(images.uncurved), last(images.uncurved)],
    [warm.map(() => 255), warm.map(() => 255)],
  )
  near(first(images.wornBytes), seen([1, 1, 1]), 'bytes stop at white')
  near(first(images.wornFloats), warm, 'floats worn after bytes are read as floats')
})
