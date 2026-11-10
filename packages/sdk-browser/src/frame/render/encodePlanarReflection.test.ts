// The mirrored view of a planar reflection follows the jitter lent to the main view (`followMainJitter`): a
// reference capture's sample offset, in the mirrored view's own pixels, its horizontal turned as its image is,
// through the render matrices as the main view's; none while the main view is drawn steady.
import test from 'node:test'
import assert from 'node:assert/strict'
import { perspectiveProjection } from '../../../../math/src/projection/camera.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { taaRenderMatrix } from '../../post/taa/frame.ts'
import { createLentJitter, NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { followMainJitter } from './encodePlanarReflection.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A runtime whose main view is lent `offset` on an 8 × 4 grid (none: drawn steady), its active view the
 *  mirrored one, drawn 6 × 3; the views whose held image was broken, by cause. */
function runtime() {
  const broken: number[] = []
  const lent = createLentJitter()
  const mirrored = { hold: {}, overrides: { ...NO_OVERRIDES, jitter: createLentJitter() } }
  const rt = {
    views: { main: { overrides: { ...NO_OVERRIDES, jitter: lent } }, active: mirrored },
    run: { gate: { breakView: (cause: number) => void broken.push(cause) } },
    gpu: { targetSize: [6, 3] },
  }
  const held = { view: mirrored, jitter: mirrored.overrides.jitter }
  return { rt: rt as unknown as WebgpuPagesRuntime, lent, held: held as never, broken }
}

/** The pixel of the world point `p` through `matrix` on a `width × height` image, x right, y up. */
function pixelOf(matrix: ArrayLike<number>, p: number[], width: number, height: number) {
  const clip = [0, 1, 3].map((row) => p.reduce((s, v, k) => s + matrix[row + k * 4]! * v, 0))
  return [((clip[0]! / clip[2]! + 1) * width) / 2, ((clip[1]! / clip[2]! + 1) * height) / 2]
}

test('the mirrored view takes the main view’s lent offset in its own pixels, its horizontal turned, and is drawn again for it', () => {
  const { rt, lent, held, broken } = runtime()
  const projection = new Float64Array(16)
  perspectiveProjection(projection, 60, 2, 0.1, 1)
  const cam = { projection, viewProjection: projection } as unknown as EngineCamera
  const point = [0.3, -0.2, -0.5, 1]
  const still = pixelOf(taaRenderMatrix(rt, cam), point, 6, 3)
  lent.offset.set([0.25, -0.375])
  lent.grid.set([8, 4])
  followMainJitter(rt, held, [6, 3])
  const moved = pixelOf(taaRenderMatrix(rt, cam), point, 6, 3)
  assert.ok(Math.abs(moved[0]! - still[0]! + 0.25) < 1e-12, 'x: the offset, turned as the image is')
  assert.ok(Math.abs(moved[1]! - still[1]! + 0.375) < 1e-12, 'y: the offset, in its own pixels')
  assert.deepEqual(broken, [CAUSE.mirrorJitterMoved], 'its held image not shown again')
  followMainJitter(rt, held, [6, 3])
  assert.equal(broken.length, 1, 'the same offset keeps it')
  lent.grid.fill(0)
  followMainJitter(rt, held, [6, 3])
  assert.deepEqual(
    pixelOf(taaRenderMatrix(rt, cam), point, 6, 3),
    still,
    'the main view steady, the mirror too',
  )
  assert.equal(broken.length, 2)
})
