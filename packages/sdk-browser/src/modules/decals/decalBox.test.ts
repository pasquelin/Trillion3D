// A decal's box on the CPU: the unit cube placed on it, and what the camera sees of it — nothing,
// at no cost, where it lies past a plane of the frustum; and a frame whose scene holds no decal
// draws none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { decalScreenExtent, decalToWorld } from './decalBox.ts'
import { decalsWaiting, encodeDecals } from './decalFrame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { transformAffinePoint } from '../../../../math/src/vector/vector.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const IDENTITY = Array.from(IDENTITY_MATRIX4)

/** The point `p` of the unit cube under the column-major `m`. */
const apply = (m: ArrayLike<number>, p: number[]) =>
  transformAffinePoint([0, 0, 0], m, p[0], p[1], p[2])

test('the unit cube is placed on the box of the decal’s own space, then by its matrix', () => {
  const moved = [...IDENTITY]
  moved[12] = 10
  const m = decalToWorld(new Float64Array(16), moved, [-1, -0.5, 0], [1, 0.5, 2])
  assert.deepEqual(apply(m, [0, 0, 0]), [9, -0.5, 0])
  assert.deepEqual(apply(m, [1, 1, 1]), [11, 0.5, 2])
})

test('a box past a plane of the frustum is not seen; one in it has the extent it covers', () => {
  // An orthographic view of [-10, 10]² on a 200 × 100 image.
  const view = [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0.5, 1]
  const box = (x: number, side: number) =>
    decalToWorld(new Float64Array(16), IDENTITY, [x, 0, 0], [x + side, side, side])
  assert.equal(decalScreenExtent(view, box(12, 2), 200, 100), 0, 'right of the frustum')
  assert.equal(decalScreenExtent(view, box(-14, 2), 200, 100), 0, 'left of it')
  // Two metres of twenty across 200 pixels: 20 of them.
  assert.equal(decalScreenExtent(view, box(0, 2), 200, 100), 20)
  // Behind a perspective eye at the origin looking down -z: unseen; around it: the whole image.
  const perspective = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0]
  const behind = decalToWorld(new Float64Array(16), IDENTITY, [-1, -1, 1], [1, 1, 3])
  assert.equal(decalScreenExtent(perspective, behind, 200, 100), 0)
  const around = decalToWorld(new Float64Array(16), IDENTITY, [-1, -1, -1], [1, 1, 1])
  assert.equal(decalScreenExtent(perspective, around, 200, 100), 200)
})

test('a frame whose scene holds no decal draws none and waits for none', () => {
  const rt = {
    context: { sceneDecals: undefined },
    gpu: { surfaces: {}, depthView: {}, targetSize: [4, 4] },
    run: { diagnostic: 'beauty' },
  } as unknown as WebgpuPagesRuntime
  assert.equal(encodeDecals(rt, {} as GPUDevice, {} as GPUCommandEncoder, {} as never), 0)
  assert.equal(decalsWaiting(rt), false)
  const empty = { ...rt, context: { sceneDecals: { count: 0 } } } as unknown as WebgpuPagesRuntime
  assert.equal(encodeDecals(empty, {} as GPUDevice, {} as GPUCommandEncoder, {} as never), 0)
})
