// The ray the backdrop is read along at a pixel, the program as shipped run in JavaScript
// (`shaderRun`): a perspective view's from the eye through the pixel; an orthographic view's along
// the view, the same for every pixel; a temporally jittered view's through the pixel the jitter moved,
// which the temporal pass resolves as the surfaces'; a planar reflection's mirrored with its camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import {
  orthographicProjection,
  perspectiveProjection,
} from '../../../../../math/src/projection/camera.ts'
import { BACKDROP_CODE } from './backdropWgsl.ts'

/** A 4 × 4 image, the eye at the origin looking down −z through `viewProj`. */
function rayOf(viewProj: Float64Array, perspective = true) {
  const inverse = invertMatrix4(new Float64Array(16), viewProj)
  const run = shaderRun<{
    backdropDir: (pixel: number[]) => number[]
    backdropUv: (dir: number[]) => number[]
  }>(BACKDROP_CODE, ['backdropDir', 'backdropUv'], {
    backdrop: {
      inverseViewProj: new Mat(Array.from(inverse)),
      eye: [0, 0, 0, perspective ? 1 : 0],
      size: [4, 4, 0, 0],
      turn: [0, 1, 1, 1],
    },
  })
  return run
}

const perspective = () => perspectiveProjection(new Float64Array(16), 90, 1, 0.1, 1)
const near = (got: number[], want: number[], what: string) =>
  want.forEach((c, i) => assert.ok(Math.abs(got[i]! - c) < 1e-6, `${what}: ${got} vs ${want}`))

test('a perspective view’s pixel reads the picture along its own ray from the eye', () => {
  const { backdropDir, backdropUv } = rayOf(perspective())
  near(backdropDir([2, 2]), [0, 0, -1], 'the centre looks down the view')
  const corner = 1 / Math.sqrt(3)
  near(backdropDir([0, 0]), [-corner, corner, -corner], 'the top left corner')
  // The long-lat mapping: the centre ahead of a camera not turned (−z), u growing to its right.
  near(backdropUv([0, 0, -1]), [0.5, 0.5], 'the centre, ahead')
  near(backdropUv([1, 0, 0]), [0.75, 0.5], 'a quarter turn to the right')
  // Straight up is the picture's top row, whatever its column: every column meets at the pole.
  near(backdropUv([0, 1, 0]).slice(1), [1], 'its top row straight up')
})

test('an orthographic view’s pixels all read the picture along the view', () => {
  const box = orthographicProjection(new Float64Array(16), -2, 2, -2, 2, 0.1, 100)
  const { backdropDir } = rayOf(box, false)
  for (const pixel of [
    [0, 0],
    [2, 2],
    [3.5, 0.5],
  ])
    near(backdropDir(pixel), [0, 0, -1], `pixel ${pixel}`)
})

test('a jittered view reads at its pixel the ray the jitter moved it to', () => {
  // Half a pixel to the right, as the temporal pass offsets an image: x' = x + j·w in clip space.
  const jitter = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.25, 0, 0, 1])
  const jittered = multiplyMatrix4(new Float64Array(16), jitter, perspective())
  near(
    rayOf(jittered).backdropDir([2, 2]),
    rayOf(perspective()).backdropDir([1.5, 2]),
    'a quarter of the device width is half a pixel of four',
  )
})

test('a planar reflection’s view reads the picture mirrored with its camera', () => {
  // The world turned over the plane y = 0 before the view: the mirrored camera's matrix.
  const mirror = new Float64Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const mirrored = multiplyMatrix4(new Float64Array(16), perspective(), mirror)
  const seen = rayOf(perspective()).backdropDir([0.5, 0.5])
  near(rayOf(mirrored).backdropDir([0.5, 0.5]), [seen[0]!, -seen[1]!, seen[2]!], 'turned over')
})
