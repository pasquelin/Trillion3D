import test from 'node:test'
import assert from 'node:assert/strict'
import { composeAffine2, normalMatrix3 } from './matrix3.ts'
import { linearPartDeterminant } from './matrix4.ts'
import { lcgRandom } from '../sequence/random.ts'
import { dotVector3 } from '../vector/vector.ts'

/** The column-major 3×3 `n` times the vector `(x, y, z)`. */
const timesMatrix3 = (
  n: ArrayLike<number>,
  [x, y, z]: readonly number[],
): [number, number, number] => [
  n[0] * x + n[3] * y + n[6] * z,
  n[1] * x + n[4] * y + n[7] * z,
  n[2] * x + n[5] * y + n[8] * z,
]

/** The point `(u, v)` through the column-major 2D affine `m`. */
const affinePoint = (m: ArrayLike<number>, u: number, v: number) => [
  m[0] * u + m[3] * v + m[6],
  m[1] * u + m[4] * v + m[7],
]

test('normalMatrix3: affine identity block yields the 3×3 identity', () => {
  const m = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1])
  const out = normalMatrix3(new Float64Array(9), m)
  assert.deepEqual([...out], [1, 0, 0, 0, 1, 0, 0, 0, 1])
})

// The determinant is summed on the cofactors the matrix needs anyway, three products fewer than
// `linearPartDeterminant`'s own expansion: the same bits, which this holds it to (the factor of a
// regular matrix is the reciprocal of that determinant, the cofactor written beside it).
test('normalMatrix3: the factor of a regular matrix is the reciprocal of linearPartDeterminant, bit for bit', () => {
  const next = lcgRandom(5)
  for (let i = 0; i < 2000; i++) {
    const m = Float64Array.from({ length: 16 }, (_, k) =>
      k % 4 === 3 ? (k === 15 ? 1 : 0) : (next() - 0.5) * 8,
    )
    const out = normalMatrix3(new Float64Array(9), m)
    const first = (m[10] * m[5] - m[6] * m[9]) * (1 / linearPartDeterminant(m))
    assert.ok(Object.is(out[0], first), `matrix ${i}`)
  }
})

test('normalMatrix3: non-uniform scale, reciprocal diagonal term by term', () => {
  const m = Float64Array.from([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 5, 0, 1, 2, 3, 1])
  const out = normalMatrix3(new Float64Array(9), m)
  assert.deepEqual([out[0], out[4], out[8]], [0.5, 1 / 3, 0.2])
  assert.deepEqual([out[1], out[2], out[3], out[5], out[6], out[7]], [0, 0, 0, 0, 0, 0])
})

test('normalMatrix3: rank-2 singular block yields the adjugate, the arrival-plane normal', () => {
  // Column 1 = 2 × column 0: singular block, but rank 2. Columns (1,0,0) and (0,0,1)
  // span the XZ plane: the primitive is FLATTENED there, its faces keep an area, and their
  // world normal is ±Y. The adjugate writes it column by column — b × c = (0, −2, 0),
  // c × a = (0, 1, 0), a × b = 0 — and any local normal outside the kernel lands there once
  // normalised. The former rule returned nine zeros, hence a surface with no normal at all.
  const m = Float64Array.from([1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const out = normalMatrix3(new Float64Array(9).fill(9), m)
  assert.deepEqual([...out], [0, -2, 0, 0, 1, 0, 0, 0, 0])
})

test('normalMatrix3: rank 2, several distinct vertex normals all land on the face normal', () => {
  // The counter-example: local triangle (0,0,0), (1,0,0), (0,1,0), scale (1,1,0) then
  // 90° around Y. Ry(90°) sends x onto −z and z onto x; composed with diag(1,1,0), its columns
  // are (0,0,−1), (0,1,0), (0,0,0) — the primitive is flattened onto the world XY plane, transformed
  // edges (0,0,−1) and (0,1,0), cross product (1,0,0): the FACE normal is +X.
  const m = Float64Array.from([0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
  const n = normalMatrix3(new Float64Array(9), m)
  // The rank-1 adjugate keeps only the z component of the local normal (columns 0 and 1
  // zero): three different vertex normals, but with a positive z component as on a
  // face that has not flipped, must all land on +X once unit — the flattened
  // face has only one normal left, the face one, and per-vertex smoothing disappears.
  const normalsLocal: Array<[number, number, number]> = [
    [0, 0, 1],
    [0.5, 0.3, 0.8],
    [-0.2, 0.9, 0.4],
  ]
  for (const [x, y, z] of normalsLocal) {
    const rendered = timesMatrix3(n, [x, y, z])
    const norm = Math.hypot(rendered[0], rendered[1], rendered[2])
    assert.ok(norm > 0, `vertex normal (${x},${y},${z}): yielded zero, ${rendered}`)
    assert.deepEqual(
      [rendered[0] / norm, rendered[1] / norm, rendered[2] / norm],
      [1, 0, 0],
      `vertex normal (${x},${y},${z}): ${rendered}, expected face normal +X`,
    )
  }
})

test('normalMatrix3: block collapsed onto a line yields the zero matrix, for lack of a face', () => {
  // All three columns on the x axis: the primitive is crushed onto a line, no face keeps
  // an area there, and the three cross products of parallel columns are zero by themselves.
  const m = Float64Array.from([1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 1])
  const out = normalMatrix3(new Float64Array(9).fill(9), m)
  assert.deepEqual([...out], new Array(9).fill(0))
})

test('normalMatrix3: a non-zero raw determinant of degenerate shape yields the adjugate, like the WGSL kernel', () => {
  // The engine's single rule (`singular.ts`) judges the NORMALISED determinant. Here the raw
  // determinant is 5e-324 — non-zero, so a `det === 0` test lets it through — but its inverse
  // is infinity: every term came out infinite or NaN. Normalised, it falls under the threshold, so
  // the adjugate goes as-is and the arrival-plane normal survives. The GPU already decided
  // this way; the CPU decides like it.
  const m = Float64Array.from([1, 0, 0, 0, 1, 5e-324, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const out = normalMatrix3(new Float64Array(9).fill(9), m)
  assert.deepEqual([...out], [5e-324, -1, 0, 0, 1, 0, 0, 0, 5e-324])
  // The local +Z normal stays carried onto +Z: the arrival plane is recovered.
  const z: [number, number, number] = [out[6], out[7], out[8]]
  assert.ok(z[2] > 0 && z[0] === 0 && z[1] === 0, `+Z normal: ${z}`)
})

test('normalMatrix3: a non-finite scale yields nine zeros, like the WGSL kernel', () => {
  // Zero, infinite or NaN scale: the normalised 3×3 is worthless, the WGSL kernel then replaces its
  // adjugate with zero, and the CPU does the same. This is an ASSUMED discrepancy with the
  // formulas that propagated NaNs; a non-finite pose is rejected
  // at engine entry, and nothing non-finite must go back into lighting.
  for (const m of [
    Float64Array.from([NaN, 0, 0, 0, 0, -0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    Float64Array.from([Infinity, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  ])
    assert.deepEqual([...normalMatrix3(new Float64Array(9).fill(9), m)], new Array(9).fill(0))
})

test('normalMatrix3: preserves normal/tangent perpendicularity under shear', () => {
  // Shear in x along y: a normal and a tangent perpendicular in object space
  // must stay so in transformed space once the normal is carried by the normal matrix.
  const m = Float64Array.from([1, 0, 0, 0, 0.7, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const normalObject: [number, number, number] = [0, 1, 0]
  const tangentObject: [number, number, number] = [1, 0, 0]
  assert.equal(dotVector3(normalObject, tangentObject), 0)
  const n = normalMatrix3(new Float64Array(9), m)
  const normalWorld = timesMatrix3(n, normalObject)
  const tangentWorld: [number, number, number] = [
    m[0] * tangentObject[0] + m[4] * tangentObject[1] + m[8] * tangentObject[2],
    m[1] * tangentObject[0] + m[5] * tangentObject[1] + m[9] * tangentObject[2],
    m[2] * tangentObject[0] + m[6] * tangentObject[1] + m[10] * tangentObject[2],
  ]
  assert.ok(Math.abs(dotVector3(normalWorld, tangentWorld)) < 1e-12)
})

test('composeAffine2: a point is turned by -rotation, scaled, then slid; zero rotation keeps -0 terms', () => {
  const m = composeAffine2(new Float64Array(9), { x: 0.25, y: -0.5 }, { x: 2, y: 3 }, Math.PI / 2)
  const at = (u: number, v: number) => affinePoint(m, u, v)
  const [x, y] = at(1, 0)
  assert.ok(Math.abs(x - 0.25) < 1e-12 && Math.abs(y - -3.5) < 1e-12)
  assert.deepEqual([m[2], m[5], m[8]], [0, 0, 1])
  const plain = composeAffine2(new Float64Array(9), { x: 0, y: 0 }, { x: 1, y: 1 }, 0)
  assert.ok(Object.is(plain[1], -0), 'the -sy·sin(0) term stays -0, the bits a sampling word takes')
})

test('composeAffine2 scaling first: a point is scaled, turned by -rotation, then slid', () => {
  const m = composeAffine2(
    new Float64Array(9),
    { x: 0.25, y: -0.5 },
    { x: 2, y: 3 },
    Math.PI / 2,
    true,
  )
  const at = (u: number, v: number) => affinePoint(m, u, v)
  const near = (got: number[], want: number[]) => got.every((x, k) => Math.abs(x - want[k]) < 1e-12)
  // (1, 0) → (2, 0) → (0, −2) → (0.25, −2.5); (0, 1) → (0, 3) → (3, 0) → (3.25, −0.5).
  assert.ok(near(at(1, 0), [0.25, -2.5]), `${at(1, 0)}`)
  assert.ok(near(at(0, 1), [3.25, -0.5]), `${at(0, 1)}`)
  const plain = composeAffine2(new Float64Array(9), { x: 0, y: 0 }, { x: 1, y: 1 }, 0, true)
  assert.ok(Object.is(plain[1], -0), 'the same -0 term')
})
