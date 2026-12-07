// The mirrored view of a planar reflection follows the jitter lent to the main view (`followMainJitter`): a
// reference capture's sample offset, in the mirrored view's own pixels, its horizontal turned as its image is,
// through the render matrices as the main view's; none while the main view is drawn steady. The composite reads its
// image through the projection that offset shifted (`drawnMirrorView`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { taaRenderMatrix } from '../../post/taa/frame.ts'
import { createLentJitter, NO_OVERRIDES } from '../../frame/backend/state/viewOverrides.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { originCamera, pixelOf } from '../../post/taa/renderPixel.fixture.ts'
import { drawnMirrorView, followMainJitter } from './jitter.ts'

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

const POINT = [0.3, -0.2, -0.5, 1]

test('the mirrored view takes the main view’s lent offset in its own pixels, its horizontal turned, and is drawn again for it', () => {
  const { rt, lent, held, broken } = runtime()
  const cam = originCamera()
  const still = pixelOf(taaRenderMatrix(rt, cam), POINT, 6, 3)
  lent.offset.set([0.25, -0.375])
  lent.grid.set([8, 4])
  followMainJitter(rt, held, 6, 3)
  const moved = pixelOf(taaRenderMatrix(rt, cam), POINT, 6, 3)
  assert.ok(Math.abs(moved[0]! - still[0]! + 0.25) < 1e-12, 'x: the offset, turned as the image is')
  assert.ok(Math.abs(moved[1]! - still[1]! + 0.375) < 1e-12, 'y: the offset, in its own pixels')
  assert.deepEqual(broken, [CAUSE.mirrorJitterMoved], 'its held image not shown again')
  followMainJitter(rt, held, 6, 3)
  assert.equal(broken.length, 1, 'the same offset keeps it')
  lent.grid.fill(0)
  followMainJitter(rt, held, 6, 3)
  assert.deepEqual(
    pixelOf(taaRenderMatrix(rt, cam), POINT, 6, 3),
    still,
    'the main view steady, the mirror too',
  )
  assert.equal(broken.length, 2)
})

test('the composite reads the mirrored image through the projection it was drawn with: a point lands where the shifted image placed it', () => {
  const { rt, lent, held } = runtime()
  const cam = { ...originCamera(), world: new Float64Array(16), near: 0.1 }
  const into = { world: [] as ArrayLike<number>, projection: new Float64Array(16), near: 0 }
  const { jitter } = held as { jitter: ReturnType<typeof createLentJitter> }
  assert.equal(drawnMirrorView(rt, cam, jitter, into), cam, 'drawn steady, the camera’s own')
  lent.offset.set([0.25, -0.375])
  lent.grid.set([8, 4])
  followMainJitter(rt, held, 6, 3)
  const read = drawnMirrorView(rt, cam, jitter, into)
  // The camera at the origin: its view is the identity, so the composite's read is its projection's.
  assert.deepEqual(
    pixelOf(read.projection, POINT, 6, 3),
    pixelOf(taaRenderMatrix(rt, cam), POINT, 6, 3),
  )
  assert.notDeepEqual(pixelOf(read.projection, POINT, 6, 3), pixelOf(cam.projection, POINT, 6, 3))
  assert.deepEqual(
    [read.projection[0], read.projection[5]],
    [cam.projection[0], cam.projection[5]],
    'the scales the prefilter reads',
  )
  assert.equal(read.near, 0.1)
})
