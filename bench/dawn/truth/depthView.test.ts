// A reference's depth and camera (#1598): the engine's reversed depth read as metres ahead of the
// camera, the sky as no surface; the camera's view and projection as the engine composes them, the
// jitter of the reference's last sample in it; the depth written beside the image and read back.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sampleOffsets } from '../../../packages/sdk-browser/src/frame/reference/referenceSamples.ts'
import { cameraMatrices, cameraRecord, type CameraRecord } from '../capture/cameraRecord.ts'
import { depthMetres, readDepthView, writeDepth } from './depthView.ts'
import { near } from '../../../packages/math/src/float/near.fixture.ts'
import { translationList } from '../../../packages/math/src/matrix/matrix4.fixture.ts'

/** A camera at `[x, 0, 0]` looking down −z, a field of 90° on a picture twice as wide as high. */
const camera = (x = 0, jitter: [number, number] = [0, 0]): CameraRecord => ({
  matrixWorld: translationList(x),
  fov: 90,
  near: 0.1,
  zoom: 1,
  aspect: 2,
  jitter,
})

/** `point` (world) through `view` then `projection`: its picture's x and y in [−1, 1], its depth. */
function project({ view, projection }: ReturnType<typeof cameraMatrices>, point: number[]) {
  const apply = (m: ArrayLike<number>, [x, y, z, w]: number[]) =>
    [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r] * w)
  const [cx, cy, cz, cw] = apply(projection, apply(view, [...point, 1]))
  return [cx / cw, cy / cw, cz / cw]
}

test('the reversed depth reads as metres ahead of the camera; the sky as no surface', () => {
  const metres = depthMetres(new Float32Array([1, 0.01, 0]), 0.1)
  assert.deepEqual(
    [...metres.slice(0, 2)].map((v) => Math.round(v * 1e4) / 1e4),
    [0.1, 10],
  )
  assert.equal(metres[2], Infinity)
})

test('the camera’s view and projection place a point as the engine draws it: depth near / distance', () => {
  const matrices = cameraMatrices(camera(5), 100, 50)
  near(project(matrices, [5, 0, -10]), [0, 0, 0.01], 'ahead')
  // 10 m to the right at 10 m ahead: half way to the picture's edge, which is 20 m wide there.
  near(project(matrices, [15, 0, -10]), [0.5, 0, 0.01], 'right')
})

test('the last sample’s jitter shifts the picture by its pixels', () => {
  const plain = project(cameraMatrices(camera(), 100, 50), [10, 0, -10])
  const shifted = project(cameraMatrices(camera(0, [0.5, -0.25]), 100, 50), [10, 0, -10])
  near(
    [shifted[0] - plain[0], shifted[1] - plain[1]],
    [(2 * 0.5) / 100, (2 * -0.25) / 50],
    'jitter',
  )
})

test('a record holds the camera as the engine draws it, and the jitter of the reference’s last sample', () => {
  const world = {
    projection: 'perspective',
    matrixWorld: { elements: new Float64Array(camera(3).matrixWorld) },
    fov: 50,
    near: 0,
    zoom: 2,
    overscan: 0,
  }
  const record = cameraRecord(world, 1.5, 8)
  const last = sampleOffsets(8).at(-1)!
  assert.deepEqual(record.jitter, [last.x, last.y])
  assert.deepEqual([record.fov, record.zoom, record.aspect], [50, 2, 1.5])
  assert.ok(record.near > 0, 'a near plane of none drawn at the default')
  assert.deepEqual(record.matrixWorld, camera(3).matrixWorld)
  assert.throws(() => cameraRecord({ ...world, projection: 'orthographic' }, 1, 8), {
    message: /^BENCH_GHOST_DEPTH: an orthographic camera/,
  })
})

test('a depth written beside its image reads back with its camera; another size is refused', (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'depth-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const metres = new Float32Array([1, 2, Infinity, 4, 5, 6])
  const file = writeDepth(join(dir, 'walk-f00011'), metres)
  assert.match(file, /walk-f00011\.depth\.f32$/)
  const read = readDepthView(file, camera(), 3, 2)
  assert.deepEqual([...read.depth], [...metres])
  assert.deepEqual([read.width, read.height], [3, 2])
  near(Array.from(read.view), Array.from(cameraMatrices(camera(), 3, 2).view), 'view')
  assert.throws(() => readDepthView(file, camera(), 2, 2), {
    message: /^BENCH_GHOST_DEPTH: .* holds 6 depths, not 2×2/,
  })
})
