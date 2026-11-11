// The sky module's backdrop (`scene.sky = { backdrop: { map } }`), as Unreal's HDRI Backdrop: a
// picture drawn at infinity where no surface is — behind a box beside the eye and one a thousand
// kilometres off alike —, its light past white as it is, turned by its rotation, followed when the
// page rewrites rows of it, and the sky light's sky: a matte box leans to the colour it shows.
//
//   node bench/dawn/proofs.ts tests/gpu/blend/backdrop.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Image } from '../world/appendProof.ts'
import { BYTES_GREEN, EXPOSURE, GREEN, MAGENTA, QUARTERS, REWRITTEN } from './backdropPage.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

type Images = Record<
  'plain' | 'turned' | 'rows' | 'dimmed' | 'green' | 'magenta' | 'dark' | 'refused',
  Image
>

/** The pixel a share `x` across and `y` up the image, its rows read from the bottom. */
const at = ({ body, w, h }: Image, x: number, y: number) => {
  const i = (Math.round(y * (h - 1)) * w + Math.round(x * (w - 1))) * 4
  return [...body.subarray(i, i + 3)]
}
/** Where the image is read: the four quarters of the sky, the boxes on the horizon, the lit box. */
const POINTS = {
  lowLeft: (i: Image) => at(i, 0.25, 0.125),
  lowRight: (i: Image) => at(i, 0.75, 0.125),
  highLeft: (i: Image) => at(i, 0.25, 0.875),
  highRight: (i: Image) => at(i, 0.75, 0.875),
  near: (i: Image) => at(i, 0.825, 0.5),
  far: (i: Image) => at(i, 0.175, 0.5),
  middle: (i: Image) => at(i, 0.5, 0.5),
}
type Read = Record<keyof typeof POINTS, number[]>

/** Linear light `x` as the display writes it without a curve: held to one, sRGB-encoded. */
function shown(x: number) {
  const v = Math.min(Math.max(x, 0), 1)
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
}
const seen = (rgb: readonly number[], exposure = EXPOSURE) => rgb.map((x) => shown(x * exposure))
const near = (got: number[], want: number[], what: string) =>
  assert.ok(
    got.every((value, c) => Math.abs(value - want[c]!) <= 2),
    `${what}: ${got}, not ${want}`,
  )

test('the backdrop is drawn at infinity, turned, followed, and lights the scene', async () => {
  const page = resolve(import.meta.dirname, 'backdropPage.ts')
  const result = (await runPageProof(page, 'backdrop')) as PageProofResult & { images: Images }
  assertSoundProof(result)
  const read = Object.fromEntries(
    Object.entries(result.images).map(([name, image]) => [
      name,
      Object.fromEntries(Object.entries(POINTS).map(([point, of]) => [point, of(image)])),
    ]),
  ) as Record<keyof Images, Read>
  console.log(JSON.stringify(read))
  const { plain, turned, rows, dimmed, green, magenta, dark, refused } = read
  for (const quarter of Object.keys(QUARTERS) as (keyof typeof QUARTERS)[])
    near(plain[quarter], seen(QUARTERS[quarter]), `${quarter}: past white, at infinity`)
  near(plain.near, seen([1, 0, 0]), 'the box beside the eye stands before it')
  near(plain.far, seen([0, 0, 1]), 'so does the box a thousand kilometres off: nothing is hidden')
  // Half a turn: what was left is right.
  near(turned.lowLeft, seen(QUARTERS.lowRight), 'turned')
  near(turned.highRight, seen(QUARTERS.highLeft), 'turned')
  near(rows.highLeft, seen(REWRITTEN), 'the rows written show')
  near(rows.highRight, seen(REWRITTEN), 'the rows written show')
  near(rows.lowLeft, seen(QUARTERS.lowLeft), 'the others stay')
  near(dimmed.lowLeft, seen(QUARTERS.lowLeft.map((x) => x / 2)), 'its intensity')
  // The sky light's sky is the picture: the grey box leans to its colour, and follows it.
  const [gr, gg, gb] = green.middle as [number, number, number]
  assert.ok(gg > 1.5 * gr && gg > 1.5 * gb, `lit green by a green sky: ${green.middle}`)
  assert.ok(gg < seen(GREEN, 1)[1]! - 20, `a grey box, darker than the sky: ${green.middle}`)
  const [mr, mg, mb] = magenta.middle as [number, number, number]
  assert.ok(mr > 1.5 * mg && mb > 1.5 * mg, `lit magenta once the picture is: ${magenta.middle}`)
  assert.ok(maxOf(dark.middle) <= 2, `no sky light, no light: ${dark.middle}`)
  near(dark.lowLeft, seen(MAGENTA, 1), 'the backdrop still shown')
  // A picture refused: no backdrop drawn, the sky light's own sky — the dome — lights the box.
  near(refused.lowLeft, [...BYTES_GREEN.subarray(0, 3)], 'the dome where the picture is refused')
  const [fr, fg, fb] = refused.middle as [number, number, number]
  assert.ok(fg > 20 && fg > 1.5 * fr && fg > 1.5 * fb, `lit by the dome: ${refused.middle}`)
})
