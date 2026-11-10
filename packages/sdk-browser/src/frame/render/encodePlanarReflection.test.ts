// The mirrored view of a planar reflection follows the jitter lent to the main view (`followMainJitter`): a
// reference capture's sample offset, in the mirrored view's own pixels, its horizontal turned as its image is,
// through the render matrices as the main view's; none while the main view is drawn steady.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE, DRAWN_FORCED } from '../../diagnostic/why/names.ts'
import { createCadence } from '../../diagnostic/time/gpu/cadence.ts'
import { taaRenderMatrix } from '../../post/taa/frame.ts'
import { createLentJitter, NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { drawnMirrorView, followMainJitter, mirrorBreaksMain } from './encodePlanarReflection.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { originCamera, pixelOf } from '../../post/taa/renderPixel.fixture.ts'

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

test('the mirrored view takes the main view’s lent offset in its own pixels, its horizontal turned, and is drawn again for it', () => {
  const { rt, lent, held, broken } = runtime()
  const cam = originCamera()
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

test('the composite reads the mirrored image through the projection it was drawn with: a point lands where the shifted image placed it', () => {
  const { rt, lent, held } = runtime()
  const cam = originCamera()
  const point = [0.3, -0.2, -0.5, 1]
  lent.offset.set([0.25, -0.375])
  lent.grid.set([8, 4])
  followMainJitter(rt, held, [6, 3])
  const into = { world: [] as ArrayLike<number>, projection: new Float64Array(16), near: 0 }
  const read = drawnMirrorView(rt, { ...cam, world: new Float64Array(16), near: 0.1 }, into)
  // The camera at the origin: its view is the identity, so the composite's read is its projection's.
  assert.deepEqual(
    pixelOf(read.projection, point, 6, 3),
    pixelOf(taaRenderMatrix(rt, cam), point, 6, 3),
  )
  assert.notDeepEqual(pixelOf(read.projection, point, 6, 3), pixelOf(cam.projection, point, 6, 3))
  assert.deepEqual(
    [read.projection[0], read.projection[5]],
    [cam.projection[0], cam.projection[5]],
    'the scales the prefilter reads',
  )
  assert.equal(read.near, 0.1)
})

test('under forced draws only a mirror image drawn for a reason of its own breaks the main view’s hold: not the forced draw, nor a sample’s jitter followed', () => {
  const forced = createCadence()
  const rt = (drawnBecause: string | null) =>
    ({ timing: { forced }, run: { drawnBecause } }) as unknown as WebgpuPagesRuntime
  assert.equal(mirrorBreaksMain(rt(DRAWN_FORCED), false), true, 'draws not forced: every image')
  const release = forced.ask(1)
  assert.equal(mirrorBreaksMain(rt(DRAWN_FORCED), false), false, 'the forced draw itself')
  assert.equal(mirrorBreaksMain(rt('texturesPending'), true), false, 'a sample’s jitter followed')
  assert.equal(mirrorBreaksMain(rt('texturesPending'), false), true, 'the mirror still converging')
  release()
})
