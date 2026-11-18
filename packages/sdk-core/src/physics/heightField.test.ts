// A static height field body: its ADD's data words, its refusals, and a region of it written again
// by HEIGHT_FIELD_WRITE — what the page sends, read without the module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FLOAT32_MAX } from '../../../math/src/constants.ts'
import { box } from '../world/geometry/basic.ts'
import { HEIGHT_FIELD_HOLE, HEIGHT_FIELD_WORDS, HEIGHT_FIELD_WRITTEN, OP, SHAPE } from './layout.ts'
import { TRIANGLE_BYTES, type PhysicsHeightField } from './options.ts'
import { resolveShape } from './shape.ts'
import { CommandWriter } from './commands.ts'
import { ObjectPhysics, type PhysicsHost } from './objectPhysics.ts'

/** A field of 3 samples a side, 2 m apart, its heights 0 to 8, its last quad a hole. */
const field = (): PhysicsHeightField => ({
  type: 'heightField',
  sampleCount: 3,
  quad: 2,
  heights: Float32Array.from({ length: 9 }, (_, k) => k),
  materials: [{ friction: 0.9 }, { friction: 0.2, restitution: 0.5 }],
  quadMaterials: Uint8Array.of(0, 1, 1, HEIGHT_FIELD_HOLE),
})
const unit = { x: 1, y: 1, z: 1 }

/** Words of a field's data: its count and material count, two a material, its heights, its quads. */
const wordsOf = (count: number, materials: number) =>
  2 + 2 * materials + count * count + (count - 1) ** 2
/** Data words as floats, for reading heights and materials. */
const floatsOf = (words: Uint32Array) => new Float32Array(words.buffer, words.byteOffset)

test("a height field's data words: its count, its materials, its heights, its quads' ranks", () => {
  const made = resolveShape(box(), { x: 3, y: 4, z: 5 }, 'static', field())
  assert.equal(made.shape, SHAPE.heightField)
  assert.deepEqual(made.size, [6, 4, 10], 'the quad scaled along x and z, the scale along y')
  const words = made.indices!,
    floats = floatsOf(words)
  assert.equal(words.length, wordsOf(3, 2))
  assert.deepEqual([words[0], words[1]], [3, 2])
  assert.deepEqual([floats[2], floats[4], floats[5]], [Math.fround(0.9), Math.fround(0.2), 0.5])
  assert.ok(Number.isNaN(floats[3]), "a restitution left out is the body's own")
  assert.deepEqual([...floats.subarray(6, 15)], [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...words.subarray(15)], [0, 1, 1, HEIGHT_FIELD_HOLE])
  assert.equal(made.triangles, Math.ceil((4 * 9 + 4) / TRIANGLE_BYTES))
})

test('a height field of no materials has one, the body’s own, and every quad of it', () => {
  const { materials: _, quadMaterials: __, ...bare } = field()
  const words = resolveShape(box(), unit, 'static', bare).indices!
  assert.equal(words.length, wordsOf(3, 1))
  assert.equal(words[1], 1)
  assert.ok(Number.isNaN(floatsOf(words)[2]) && Number.isNaN(floatsOf(words)[3]))
  assert.deepEqual([...words.subarray(4 + 9)], [0, 0, 0, 0])
})

test('a height field that moves, or whose sizes disagree, is refused', () => {
  const refused = (shape: PhysicsHeightField, type: 'static' | 'dynamic' = 'static', s = unit) =>
    assert.throws(() => resolveShape(box(), s, type, shape, 'ground'), {
      code: 'PHYSICS_FAILED',
      message: /"ground"/,
    })
  refused(field(), 'dynamic')
  refused({ ...field(), sampleCount: 1, heights: [0] })
  refused({ ...field(), sampleCount: 2.5 })
  refused({ ...field(), heights: [0, 1, 2] })
  refused({ ...field(), quadMaterials: [0, 0] })
  refused({ ...field(), materials: [] })
  refused({ ...field(), materials: new Array(HEIGHT_FIELD_HOLE).fill({}) })
  refused({ ...field(), quad: 0 })
  refused(field(), 'static', { x: -1, y: 1, z: 1 })
  assert.doesNotThrow(() =>
    resolveShape(box(), unit, 'static', { ...field(), materials: new Array(254).fill({}) }),
  )
})

test('a height field of under 3 samples, a height not finite or a rank of no material is refused', () => {
  const refused = (shape: PhysicsHeightField) =>
    assert.throws(() => resolveShape(box(), unit, 'static', shape, 'ground'), {
      code: 'PHYSICS_FAILED',
      message: /"ground"/,
    })
  // Two samples a side are one block of Jolt's: it makes none.
  refused({ ...field(), sampleCount: 2, heights: [0, 0, 0, 0], quadMaterials: [0] })
  for (const height of [NaN, Infinity, -Infinity, 1e39])
    refused({ ...field(), heights: [0, 1, 2, 3, height, 5, 6, 7, 8] })
  for (const rank of [2, 254, -1, 0.5]) refused({ ...field(), quadMaterials: [0, rank, 1, 1] })
  const { materials: _, ...owned } = field()
  refused(owned)
  const noGround = { ...field(), heights: new Array(9).fill(FLOAT32_MAX) }
  assert.doesNotThrow(() => resolveShape(box(), unit, 'static', noGround), 'no ground is a height')
})

test('a height field whose material leaves a rubber or a print not a share of 0 to 1 is refused', () => {
  // A page's own values, any kind: what the types would hold the page to, the check holds it to.
  const refused = (material: Record<string, unknown>) =>
    assert.throws(
      () =>
        resolveShape(
          box(),
          unit,
          'static',
          { ...field(), materials: [{}, material as { rubber?: number; print?: number }] },
          'ground',
        ),
      { code: 'PHYSICS_FAILED', message: /"ground".*rubber and the print/ },
    )
  for (const share of [NaN, -0.1, 1.5, null, true, '0.7']) {
    refused({ rubber: share })
    refused({ print: share })
  }
  const shares = { ...field(), materials: [{ rubber: 0 }, { rubber: 1, print: 0.5 }] }
  assert.doesNotThrow(() => resolveShape(box(), unit, 'static', shares), 'shares within 0 to 1')
})

test('a region written again: its header, then its values row by row from the field', () => {
  const writer = new CommandWriter(),
    shape = field()
  writer.heightFieldWrite(7, 'heights', { x: 1, z: 1, width: 2, depth: 2 }, shape.heights, 3)
  writer.heightFieldWrite(
    7,
    'materials',
    { x: 1, z: 0, width: 1, depth: 2 },
    shape.quadMaterials,
    2,
  )
  writer.heightFieldWrite(7, 'materials', { x: 0, z: 0, width: 2, depth: 1 }, undefined, 2)
  const words = writer.take(),
    floats = floatsOf(words)
  const header = (at: number) => [...words.subarray(at, at + HEIGHT_FIELD_WORDS)]
  assert.deepEqual(header(0), [OP.heightFieldWrite, 7, HEIGHT_FIELD_WRITTEN.heights, 1, 1, 2, 2])
  assert.deepEqual([...floats.subarray(7, 11)], [4, 5, 7, 8])
  assert.deepEqual(header(11), [OP.heightFieldWrite, 7, HEIGHT_FIELD_WRITTEN.materials, 1, 0, 1, 2])
  assert.deepEqual([...words.subarray(18, 20)], [1, HEIGHT_FIELD_HOLE])
  assert.deepEqual([...words.subarray(27, 29)], [0, 0], 'a field of no ranks writes zeros')
  assert.equal(words.length, 29)
})

test('a body writes a region of its height field through its host; outside it, refused', () => {
  const calls: unknown[][] = []
  const host = { heightField: (...args: unknown[]) => calls.push(args) } as unknown as PhysicsHost
  const body = new ObjectPhysics({ type: 'static', shape: field() })
  body.writeHeightField('heights', { x: 0, z: 0, width: 3, depth: 3 })
  assert.equal(calls.length, 0, 'detached, nothing is asked: the ADD reads the arrays')
  body._host = host
  body.writeHeightField('materials', { x: 1, z: 1, width: 1, depth: 1 })
  assert.deepEqual(calls, [[body, 'materials', { x: 1, z: 1, width: 1, depth: 1 }]])
  for (const region of [
    { x: 0, z: 0, width: 3, depth: 1 },
    { x: -1, z: 0, width: 1, depth: 1 },
    { x: 0, z: 0, width: 0, depth: 1 },
    { x: 0.5, z: 0, width: 1, depth: 1 },
  ])
    assert.throws(() => body.writeHeightField('materials', region), RangeError)
  assert.doesNotThrow(() => body.writeHeightField('heights', { x: 0, z: 2, width: 3, depth: 1 }))
  assert.throws(
    () =>
      new ObjectPhysics('static').writeHeightField('heights', { x: 0, z: 0, width: 1, depth: 1 }),
    TypeError,
  )
})

test('a region written again of a height not finite or a rank of no material is refused', () => {
  const calls: unknown[][] = []
  const host = { heightField: (...args: unknown[]) => calls.push(args) } as unknown as PhysicsHost
  const shape = field(),
    body = new ObjectPhysics({ type: 'static', shape })
  body._host = host
  ;(shape.heights as Float32Array)[4] = NaN
  ;(shape.quadMaterials as Uint8Array)[0] = 2
  const one = { x: 1, z: 1, width: 1, depth: 1 }
  assert.throws(() => body.writeHeightField('heights', one), /finite: NaN at \(1, 1\)/)
  assert.throws(() => body.writeHeightField('materials', { ...one, x: 0, z: 0 }), /2 at \(0, 0\)/)
  assert.equal(calls.length, 0, 'nothing refused is sent')
  // Outside the region, values are not sent: not read.
  body.writeHeightField('heights', { x: 0, z: 0, width: 1, depth: 1 })
  body.writeHeightField('materials', one)
  assert.equal(calls.length, 2)
})
