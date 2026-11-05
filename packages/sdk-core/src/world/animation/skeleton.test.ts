import test from 'node:test'
import assert from 'node:assert/strict'
import { Skeleton, paletteReach, paletteStretch } from './skeleton.ts'
import { Object3D } from '../object/object3d.ts'
import { Matrix4 } from '../math/matrix4.ts'
import { assertBits } from '../../../../math/src/float/bits.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { linearPartIdentityDistanceSq } from '../../../../math/src/matrix/singular.ts'
import { distanceVector3 } from '../../../../math/src/vector/vector.ts'

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

test('skeleton palettes keep joint order, explicit binds, mesh transforms and output offsets', () => {
  const a = new Object3D(),
    b = new Object3D()
  a.position.set(2, 3, 4)
  b.position.set(-4, 5, 6)
  a.updateMatrixWorld(true)
  b.updateMatrixWorld(true)
  const skeleton = new Skeleton([a, b])
  assert.equal(skeleton.isSkeleton, true)
  assert.equal(skeleton.bones[1], b)
  assert.deepEqual([...skeleton.boneInverses.slice(12, 15)], [-2, -3, -4])
  assert.deepEqual([...skeleton.boneInverses.slice(28, 31)], [4, -5, -6])
  const mesh = new Matrix4().makeTranslation(1, 2, 3),
    out = new Float32Array(30).fill(99)
  assert.equal(skeleton.palette(mesh.elements, out, 3), out)
  assert.deepEqual([...out.slice(0, 3)], [99, 99, 99])
  assert.deepEqual([...out.slice(27)], [99, 99, 99])
  assert.deepEqual([...out.slice(3, 15)], [1, 0, 0, -1, 0, 1, 0, -2, 0, 0, 1, -3])
  assert.deepEqual([...out.slice(15, 27)], [1, 0, 0, -1, 0, 1, 0, -2, 0, 0, 1, -3])
  const explicit = new Skeleton([a, b], [...new Matrix4().elements, ...new Matrix4().elements, 99])
  assert.equal(explicit.boneInverses.length, 32)
  assert.deepEqual(
    [...explicit.palette(new Matrix4().elements, new Float32Array(24)).slice(0, 12)],
    [1, 0, 0, 2, 0, 1, 0, 3, 0, 0, 1, 4],
  )
})

test('palette reach includes translated points and spheres stretched on each axis', () => {
  const translated = [1, 0, 0, 3, 0, 1, 0, 4, 0, 0, 1, 12]
  assert.equal(paletteReach(new Float32Array(translated), 0, 1, [2, 3, 4, 0]), 13)
  const stretch = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0]
  const palette = new Float32Array([99, 99, ...identity, ...stretch, ...translated])
  assert.equal(paletteReach(palette, 2, 1, [8, 9, 10, 3]), 0)
  assert.equal(paletteReach(palette, 14, 1, [1, 2, 3, 0]), Math.sqrt(98))
  assert.ok(Math.abs(paletteReach(palette, 14, 1, [0, 0, 0, 2]) - 2 * Math.sqrt(14)) < 1e-12)
  assert.equal(paletteReach(palette, 2, 3, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 13)
  assert.equal(paletteReach(palette, 2, 3, [0, 0, 0, 0]), 0)
  assert.equal(paletteReach(palette, 2, 0, []), 0)
})

test('palette stretch is the largest singular value in both shear directions, largest joint', () => {
  const xShear = [1, 3, 0, 100, 0, 1, 0, -200, 0, 0, 1, 300]
  const yShear = [1, 0, 0, 0, 3, 1, 0, 0, 0, 0, 1, 0]
  // [[1, 3], [0, 1]] stretches by (3 + √13) / 2, below its longest row or column sum, 4.
  for (const matrix of [xShear, yShear])
    assert.ok(
      Math.abs(paletteStretch(new Float32Array(matrix), 0, 1) - (3 + Math.sqrt(13)) / 2) < 1e-12,
    )
  const p = new Float32Array([99, ...identity, ...xShear, ...[1, 0, 0, 0, 0, -7, 0, 0, 0, 0, 2, 0]])
  assert.equal(paletteStretch(p, 1, 3), 7)
  assert.equal(paletteStretch(p, 1, 0), 1)
  assert.equal(paletteStretch(new Float32Array(identity), 0, 1), 1)
})

test('a palette is the upper rows of meshInverse · bone · bind, each rounded once into float32', () => {
  const bones = [new Object3D(), new Object3D()]
  bones[0].position.set(0.1, 0.2, 0.3)
  bones[0].scale.set(1.1, -0.7, 1.3)
  bones[1].position.set(-1e7, 1 / 3, 1e-7)
  bones[1].quaternion.set(0.1, 0.2, 0.3, 0.9).normalize()
  for (const bone of bones) bone.updateMatrixWorld(true)
  const binds = Float64Array.from({ length: 32 }, (_, i) => (i % 5 === 0 ? 1.1 : i / 7 - 1))
  binds[3] = NaN
  binds[20] = -0
  const mesh = new Matrix4().makeTranslation(1 / 7, 3, -1 / 9).elements
  const skeleton = new Skeleton(bones, binds)
  const out = skeleton.palette(mesh, new Float32Array(24))
  const meshInverse = invertMatrix4(new Float64Array(16), mesh)
  for (const [j, bone] of bones.entries()) {
    const joint = multiplyMatrix4(
      new Float64Array(16),
      bone.matrixWorld.elements,
      skeleton.inverses[j],
    )
    const whole = multiplyMatrix4(new Float64Array(16), meshInverse, joint)
    const rows = [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14].map((at) => whole[at])
    assertBits(out.subarray(j * 12, j * 12 + 12), Float32Array.from(rows), `joint ${j}`)
  }
})

test('a palette reads each bone once, in joint order, its world before its elements', () => {
  const reads: string[] = []
  const held = Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 2 : 0))
  const bones = ['a', 'b'].map((name) => ({
    get matrixWorld() {
      reads.push(`${name} world`)
      return {
        get elements() {
          reads.push(`${name} elements`)
          return held
        },
      }
    },
  }))
  const skeleton = new Skeleton(bones as unknown as Object3D[], new Float64Array(32))
  skeleton.palette(new Matrix4().elements, new Float32Array(24))
  assert.deepEqual(reads, ['a world', 'a elements', 'b world', 'b elements'])
})

test('a bone that composes on read is multiplied as that read left it', () => {
  // Each read moves the bone: the palette takes the numbers of that read, not an earlier one's.
  const elements = new Matrix4().elements
  const bone = {
    matrixWorld: {
      get elements() {
        elements[12] += 1
        return elements
      },
    },
  }
  const bind = new Matrix4().elements
  const skeleton = new Skeleton([bone, bone] as unknown as Object3D[], [...bind, ...bind])
  const out = skeleton.palette(new Matrix4().elements, new Float32Array(24))
  assert.equal(out[3], 1)
  assert.equal(out[15], 2)
})

test('paletteReach is the distance a centre moves plus the stretch of its radius, NaN included', () => {
  const palette = Float32Array.from({ length: 26 }, (_, i) => (i % 3 === 0 ? 1.1 : i * 0.01))
  const reach = [0.5, -1, 2, 0.25, 3, 0, -0, 1 / 3]
  const at = 2
  let most = 0
  const carried = new Float64Array(3)
  for (let j = 0; j < 2; j++) {
    // Each row of four, summed left to right: where the joint carries its centre.
    const row = (k: number) =>
      palette[at + j * 12 + k] * reach[j * 4] +
      palette[at + j * 12 + k + 1] * reach[j * 4 + 1] +
      palette[at + j * 12 + k + 2] * reach[j * 4 + 2] +
      palette[at + j * 12 + k + 3]
    carried[0] = row(0)
    carried[1] = row(4)
    carried[2] = row(8)
    const frobenius = linearPartIdentityDistanceSq(palette, at + j * 12)
    const moved = distanceVector3(carried, reach, 0, j * 4)
    most = Math.max(most, moved + Math.sqrt(frobenius) * reach[j * 4 + 3])
  }
  assert.ok(Object.is(paletteReach(palette, at, 2, reach), most))
  assert.ok(Object.is(paletteReach(palette, at, 2, Float64Array.from(reach)), most))
  // A joint without its four reach numbers is not read; a NaN anywhere stays.
  assert.ok(
    Object.is(paletteReach(palette, at, 2, reach.slice(0, 7)), paletteReach(palette, at, 1, reach)),
  )
  palette[at + 1] = NaN
  assert.ok(Object.is(paletteReach(palette, at, 1, reach), NaN))
  assert.ok(Object.is(paletteReach(palette, at, 1, [NaN, 0, 0, 0]), NaN))
})
