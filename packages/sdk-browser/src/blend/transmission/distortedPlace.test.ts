// The scene a bending glass shows over water that read its bed off its texels' centres (`distortedScene`, `distortionWgsl.ts`): the bed of the
// place the glass moved to. Taken from the texel there, whose bed lies up to half a texel aside, fine lines waved behind the glass. The edge of
// a rock that comes out of the water, read at its texels' centres, stays where it is without the place. Mutant: the four texels read after
// the shift alone looked at, the edge moves by 0.4 texel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SAMPLE_PLACE_WGSL } from '../../post/taa/samplePlaceWgsl.ts'
import { DISTORTION_SCALE } from '../distortionFudge.ts'
import { DISTORTION_WGSL } from './distortionWgsl.ts'

const SIZE = [32, 32]
/** How many texels right and down the glass moves the scene. */
const MOVED = [6.3, -3.6]
/** Where the texel `x` read its bed, off its centre, texels: another place each column. */
const placeAt = (x: number) => [((x * 5) % 16) / 16 - 0.46875, 0.21875]

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)

type Load = (texel: number[]) => number[]
/** `distortedScene` over a copy whose bilinear read is `sample`, asked in texels, behind a glass that moves it by `by` texels, and over water
 *  whose normals are `place`, or none. */
function glass(by: number[], sample: Load, place?: Load) {
  return shaderRun<{ distortedScene: Load }>(
    wgslProgram('', [DISTORTION_WGSL]),
    ['distortedScene'],
    {
      view: { viewport: [...SIZE, 0, 0] },
      distortionOffsets: { kind: 'offsets' },
      distortionScene: { kind: 'scene' },
      distortionSampler: {},
      distortionPlace: { kind: 'place' },
      textureDimensions: (t: { kind: string }) => (t.kind === 'place' && !place ? [1, 1] : SIZE),
      textureLoad: (t: { kind: string }, texel: number[]) => {
        if (t.kind === 'place') return place!(texel)
        const [right, down] = by.map((far) => (far / SIZE[0]!) * DISTORTION_SCALE)
        return [Math.max(right!, 0), Math.max(down!, 0), Math.max(-right!, 0), Math.max(-down!, 0)]
      },
      textureSampleLevel: (_t: unknown, _s: unknown, uv: number[]) =>
        sample(uv.map((v, axis) => v * SIZE[axis]!)),
    },
  ).distortedScene
}

/** Where the pixel `pixel` samples the copy, in its texels, over water that says where it read its bed, or none. */
function sampledAt(pixel: number[], water: boolean) {
  let at: number[] = []
  const sample = (asked: number[]) => ((at = asked), [0, 0, 0, 1])
  glass(
    MOVED,
    sample,
    water ? ([x]) => [...withPlace([0, 1, 0], placeAt(x!)), 0] : undefined,
  )(pixel)
  return at
}

test('a glass that bends the bed samples the copy where its bed is the one it moved to', () => {
  for (let x = 4; x < 20; x++) {
    const pixel = [x + 0.5, 12.5]
    const moved = pixel.map((v, axis) => v + MOVED[axis]!)
    const place = placeAt(Math.floor(moved[0]!))
    sampledAt(pixel, false).forEach((v, axis) => assert.ok(Math.abs(v - moved[axis]!) < 1e-6))
    sampledAt(pixel, true).forEach((v, axis) =>
      assert.ok(Math.abs(v + place[axis]! - moved[axis]!) < 0.04, `${x}: ${v}, ${place}`),
    )
  }
})

test('the edge of a rock out of the water stays where it is behind a glass that bends it', () => {
  const PHASES = 32
  for (const side of [1, -1])
    for (const off of [0.47, 0.22, -0.22, -0.47])
      for (const by of [3, 3.3, 3.6]) {
        /** How much of the rock a row shows, texels, the mean of the image's shifts. */
        const covers = (told: boolean) => {
          let sum = 0
          for (let k = 0; k < PHASES; k++) {
            const shift = (k + 0.5) / PHASES - 0.5
            const rock = (x: number) => side * (x + 0.5 - shift - 16) >= 0
            const sample = ([x]: number[]) => {
              const [left, share] = [Math.floor(x! - 0.5), x! - 0.5 - Math.floor(x! - 0.5)]
              return [Number(rock(left)) * (1 - share) + Number(rock(left + 1)) * share, 0, 0, 1]
            }
            const water: Load = ([x]) =>
              rock(x!) ? [0, 0, 0, 0] : [...withPlace([0, 1, 0], [off, 0.01]), 0]
            const scene = glass([by, 0], sample, told ? water : undefined)
            for (let x = 6; x < 20; x++) sum += scene([x + 0.5, 16.5])[0]!
          }
          return sum / PHASES
        }
        const moved = Math.abs(covers(true) - covers(false))
        assert.ok(moved < 0.02, `side ${side}, place ${off}, glass ${by}: ${moved} texel`)
      }
})
