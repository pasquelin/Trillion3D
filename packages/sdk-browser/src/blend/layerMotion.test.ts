// The layers' motion decided on the CPU (`layerMotion.ts`): each item's matrix taking its point in the
// world now to where it stood when the last image drew it (`writeLayerMotions`), zeros where its motion
// is not the matrix's to tell, and the span of items whose matrix changed — the one written to the queue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeLayerMotions, type ChangedSpan } from './layerMotion.ts'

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
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

test("each item's matrix takes its point now to where it stood in the last image, zeros where it cannot tell, and only the items it changed are told", () => {
  const car = { matrix: { elements: translation(1, 0, 4) } },
    shop = { matrix: { elements: translation(-2, 0, 6) } },
    flag = { matrix: { elements: translation(0, 1, 5) } }
  const items = [car, shop, flag]
  const drawn = new WeakMap<object, Float64Array>()
  const out = new Float32Array(16 * items.length)
  const span: ChangedSpan = { first: 0, past: 0 }
  const unknown = (i: number) => i === 2 // the flag waves by an offset
  // The first image: nothing drawn before, every matrix zeros as the table holds them: none told.
  writeLayerMotions(out, items, drawn, unknown, span)
  assert.ok(out.every((v) => v === 0), 'nothing drawn before')
  assert.ok(span.first >= span.past, 'nothing changed')
  // The car moves 2.5 along x; the shop stands; the flag still cannot tell.
  car.matrix.elements = translation(3.5, 0, 4)
  writeLayerMotions(out, items, drawn, unknown, span)
  const local = [0.5, 0.25, -0.5, 1]
  const nowCar = times(car.matrix.elements, local),
    thenCar = times(translation(1, 0, 4), local)
  close(times(out, nowCar, 0), thenCar, "the car's point where it stood")
  close([...out.subarray(16, 32)], IDENTITY, 'the shop stood: the identity')
  assert.ok(out.subarray(32, 48).every((v) => v === 0), 'the flag: zeros')
  assert.deepEqual([span.first, span.past], [0, 2], 'the car and the shop told')
  // The next image, the car standing where it now stands: the identity, the car alone told.
  writeLayerMotions(out, items, drawn, unknown, span)
  close([...out.subarray(0, 16)], IDENTITY, 'the car kept where it was drawn')
  assert.deepEqual([span.first, span.past], [0, 1])
  // Then every layer stands, the camera alone moving: nothing told.
  writeLayerMotions(out, items, drawn, unknown, span)
  assert.ok(span.first >= span.past, 'a camera that moves over layers that stand writes none')
})
