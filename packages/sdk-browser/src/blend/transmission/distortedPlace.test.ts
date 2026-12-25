// The scene a bending glass shows over water that read its bed off its texels' centres (`distortedScene`, `distortionWgsl.ts`): the bed of the
// place the glass moved to. Taken from the texel there, whose bed lies up to half a texel aside, fine lines waved behind the glass.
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

/** Where the pixel `pixel` samples the copy, in its texels, over water that says where it read its bed, or none. */
function sampledAt(pixel: number[], water: boolean) {
  let at: number[] = []
  const { distortedScene } = shaderRun<{ distortedScene: (pixel: number[]) => number[] }>(
    wgslProgram('', [DISTORTION_WGSL]),
    ['distortedScene'],
    {
      view: { viewport: [...SIZE, 0, 0] },
      distortionOffsets: { kind: 'offsets' },
      distortionScene: { kind: 'scene' },
      distortionSampler: {},
      distortionPlace: { kind: 'place' },
      textureDimensions: (t: { kind: string }) => (t.kind === 'place' && !water ? [1, 1] : SIZE),
      textureLoad: (t: { kind: string }, texel: number[]) => {
        if (t.kind === 'place') return [...withPlace([0, 1, 0], placeAt(texel[0]!)), 0]
        const [right, down] = MOVED.map((by) => (by / SIZE[0]!) * DISTORTION_SCALE)
        return [Math.max(right!, 0), Math.max(down!, 0), Math.max(-right!, 0), Math.max(-down!, 0)]
      },
      textureSampleLevel: (_t: unknown, _s: unknown, uv: number[]) => {
        at = uv.map((v, axis) => v * SIZE[axis]!)
        return [0, 0, 0, 1]
      },
    },
  )
  distortedScene(pixel)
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
