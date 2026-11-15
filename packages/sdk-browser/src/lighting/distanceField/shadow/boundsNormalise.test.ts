// The hull's normals are made unit by `normalise` (`bounds.ts`), a copy kept beside the shared rule
// (`normalizeVector3`): the same bits for every vector at least 2^-1024 long — the far band of
// `length3` included, squares below `NORMAL_SQUARES` (subnormal ones too) and past the largest
// double (components above 1e154), -0, a unit vector, a vector of no length. Shorter than that, the
// shared rule scales the vector up before it divides, where the copy would multiply by an infinite
// reciprocal: a hull's normals are crosses of edges a centimetre long at least, never in that band.
// Red where either rule's terms or order drift from the other's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { length3, normalizeVector3 } from '../../../../../math/src/vector/vector.ts'
import { normalise } from './bounds.ts'

/** Whether the vector `x, y, z` lies where the two rules agree: of no length, or at least 2^-1024 long. */
const outsideRescue = (x: number, y: number, z: number) => {
  const length = length3(x, y, z)
  return !(length > 0 && 1 / length === Infinity)
}

/** The vector `x, y, z` made unit by both rules: the same bits, -0 and NaN told apart. */
function bothAgree(x: number, y: number, z: number) {
  const mine = new Float64Array([x, y, z])
  const shared = new Float64Array([x, y, z])
  normalise(mine)
  normalizeVector3(shared)
  for (let k = 0; k < 3; k++)
    assert.ok(Object.is(mine[k], shared[k]), `(${x}, ${y}, ${z})[${k}]: ${mine[k]} ≠ ${shared[k]}`)
}

test('the edges of the length rule: the same unit vector as the shared rule', () => {
  const edges: [number, number, number][] = [
    [0, 0, 0],
    [-0, 0, -0],
    [1, 0, 0],
    [0, -1, 0],
    [3, 4, 12],
    [1e-160, 2e-160, -3e-160],
    [1e-300, 1e-300, 1e-300],
    [2 ** -1020, 0, 0],
    [1e155, -1e155, 1e155],
    [1e300, 1e300, -1e300],
    [Number.MAX_VALUE, Number.MAX_VALUE, 0],
    [Infinity, 1, 0],
    [NaN, 1, 1],
    [-0, 1e-200, 0],
  ]
  for (const [x, y, z] of edges) {
    assert.ok(outsideRescue(x, y, z), `(${x}, ${y}, ${z}) is outside the rescue band`)
    bothAgree(x, y, z)
  }
})

test('random vectors from 1e-300 to 1e300: the same unit vector as the shared rule', () => {
  const random = mulberry32(1599)
  let checked = 0
  for (let k = 0; k < 20_000; k++) {
    const scale = 10 ** Math.round(600 * random() - 300)
    const [x, y, z] = [0, 1, 2].map(() => (2 * random() - 1) * scale)
    if (!outsideRescue(x, y, z)) continue
    bothAgree(x, y, z)
    checked++
  }
  assert.ok(checked > 19_000, `${checked} vectors checked`)
})
