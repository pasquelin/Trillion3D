// The face copy (`copyCaptureFaceMain`, `captureWgsl.ts`), run in JavaScript by `shaderRun`: beside the face's colour it writes the
// radial distance from the capture's point of what its texel saw — the depth along the axis, `near / z` of the reversed infinite
// projection, times the length of the texel's ray —, the sky's at the half float's end, and 0 where the face has no depth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { CAPTURE_COPY_CODE, CAPTURE_COPY_ENTRY } from './captureWgsl.ts'

const SIDE = 64
const NEAR = 0.05
const HALF_MAX = 65504

/** The copy's output at `pixel` of a face whose depth reads `z` everywhere; `depth` whether the face has one, `sky` the distance the
 *  sky light's fade ends at where it fades the capture. */
function copied(pixel: number[], z: number, depth = true, sky?: number) {
  const run = shaderRun<
    Record<string, (pixel: number[]) => { colour: number[]; distance: number }>
  >(CAPTURE_COPY_CODE, [CAPTURE_COPY_ENTRY], {
    copy: {
      flags: [sky === undefined ? 0 : 1, depth ? 1 : 0, 0, 0],
      depth: [NEAR, sky ?? 0, 1 / SIDE, 0],
      image: [1, 1, 1, 1],
    },
    scene: 'scene',
    sceneSampler: 'sampler',
    sceneDepth: 'depth',
    textureSampleLevel: () => [0.5, 0.25, 0.125, 1],
    textureLoad: () => z,
    textureDimensions: () => [SIDE, SIDE],
  })
  return run[CAPTURE_COPY_ENTRY]([...pixel, 0, 1])
}

test('the copy writes the radial distance of what each texel saw, longer off the face’s axis', () => {
  // The face's centre: along the axis, near / z.
  const centre = copied([SIDE / 2, SIDE / 2], NEAR / 2)
  assert.ok(Math.abs(centre.distance - 2) < 1e-5, `${centre.distance}`)
  assert.deepEqual(centre.colour, [0.5, 0.25, 0.125, 1])
  // A face's corner: the ray's length, √3 times the axis's depth.
  const corner = copied([0, 0], NEAR / 2)
  assert.ok(Math.abs(corner.distance - 2 * Math.sqrt(3)) < 1e-5, `${corner.distance}`)
})

test('the sky is written at the half float’s end, a face with no depth at 0', () => {
  assert.equal(copied([SIDE / 2, SIDE / 2], 0).distance, HALF_MAX)
  assert.equal(copied([SIDE / 2, SIDE / 2], NEAR / 2, false).distance, 0)
})

test('under a sky light that fades the capture, the distance is written and the alpha faded as before', () => {
  // Two metres, well short of 0.8 of the sky's ten: the texel whole.
  const short = copied([SIDE / 2, SIDE / 2], NEAR / 2, true, 10)
  assert.deepEqual(short.colour, [0.5, 0.25, 0.125, 1])
  assert.ok(Math.abs(short.distance - 2) < 1e-5, `${short.distance}`)
  // Nine metres, halfway through the fade from eight to ten: half the coverage, the colour premultiplied by it.
  const fading = copied([SIDE / 2, SIDE / 2], NEAR / 9, true, 10)
  fading.colour.forEach((c, i) =>
    assert.ok(Math.abs(c - [0.25, 0.125, 0.0625, 0.5][i]) < 1e-5, `${fading.colour}`),
  )
  assert.ok(Math.abs(fading.distance - 9) < 1e-5, `${fading.distance}`)
})
