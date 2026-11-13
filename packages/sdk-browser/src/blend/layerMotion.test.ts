// The layers' motion decided on the CPU (`layerMotion.ts`): drawn only on an image where the camera or
// an item moved (`layersMoved`), each item's matrix taking its point in the world now to the last
// image's clip space (`writeLayerMotions`), zeros where its motion is not the matrix's to tell.
import test from 'node:test'
import assert from 'node:assert/strict'
import { layersMoved, writeLayerMotions } from './layerMotion.ts'

/** A column-major translation. */
const translation = (x: number, y: number, z: number) =>
  Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
/** `m` (sixteen numbers from `at`, column-major) times the column `v`. */
const times = (m: ArrayLike<number>, v: number[], at = 0) =>
  [0, 1, 2, 3].map((r) => v.reduce((sum, value, c) => sum + m[at + c * 4 + r]! * value, 0))
const close = (actual: number[], expected: number[], what: string) =>
  assert.deepEqual(
    actual.map((v) => +v.toFixed(5)),
    expected.map((v) => +v.toFixed(5)),
    what,
  )

/** A view-projection of the last image: a perspective-like matrix, its `w` the depth. */
const BEFORE = Float64Array.from([0.8, 0, 0, 0, 0, 1.2, 0, 0, 0.1, -0.05, 0, 1, 0.3, -0.2, 0.05, 0])

test('an image draws the motion only where the poses moved and an item was drawn elsewhere, or not drawn', () => {
  const car = { matrix: { elements: translation(1, 0, 0) } },
    shop = { matrix: { elements: translation(0, 0, 0) } }
  const drawn = new WeakMap<object, Float64Array>()
  assert.equal(layersMoved([car, shop], drawn, true), true, 'never drawn')
  drawn.set(car, translation(1, 0, 0))
  drawn.set(shop, translation(0, 0, 0))
  assert.equal(layersMoved([car, shop], drawn, true), false, 'drawn where they stand')
  car.matrix.elements = translation(1.25, 0, 0)
  assert.equal(layersMoved([car, shop], drawn, true), true, 'the car moved')
  assert.equal(layersMoved([car, shop], drawn, false), false, 'no pose moved this image')
})

test("each item's matrix takes its point now to the last image's clip space, zeros where it cannot tell", () => {
  const car = { matrix: { elements: translation(1, 0, 4) } },
    shop = { matrix: { elements: translation(-2, 0, 6) } },
    flag = { matrix: { elements: translation(0, 1, 5) } }
  const items = [car, shop, flag]
  const drawn = new WeakMap<object, Float64Array>()
  const out = new Float32Array(16 * items.length)
  const unknown = (i: number) => i === 2 // the flag waves by an offset
  // The first image: nothing drawn before, every matrix zeros, every world kept.
  writeLayerMotions(out, items, BEFORE, drawn, unknown)
  assert.ok(out.every((v) => v === 0), 'nothing drawn before')
  // The car moves 2.5 along x; the shop stands; the flag still cannot tell.
  car.matrix.elements = translation(3.5, 0, 4)
  writeLayerMotions(out, items, BEFORE, drawn, unknown)
  const local = [0.5, 0.25, -0.5, 1]
  const nowCar = times(car.matrix.elements, local),
    thenCar = times(translation(1, 0, 4), local)
  close(times(out, nowCar, 0), times(BEFORE, thenCar), "the car's point where the last image saw it")
  close([...out.subarray(16, 32)], [...BEFORE], 'the shop stood: the last view-projection alone')
  assert.ok(out.subarray(32, 48).every((v) => v === 0), 'the flag: zeros')
  // The next image, the car standing where it now stands: the last view-projection alone.
  writeLayerMotions(out, items, BEFORE, drawn, unknown)
  close([...out.subarray(0, 16)], [...BEFORE], 'the car kept where it was drawn')
})
