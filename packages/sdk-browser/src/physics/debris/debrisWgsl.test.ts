// The pass that writes the debris' worlds, run on the processor: between the two poses of a record,
// about the origin of the records in doubles, as the composition's worlds pass reads a parent.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEBRIS_AT,
  DEBRIS_BODY_FLOATS,
} from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { composeMatrix4At } from '../../../../math/src/matrix/matrix4Compose.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { DEBRIS_PLACE_WGSL } from './debrisWgsl.ts'

const turned = (angle: number) => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]
/** The doubles of `values`, each its high word first, as the shaders hold them. */
const doubles = (values: ArrayLike<number>) => {
  const words = new Uint32Array(Float64Array.from(values).buffer)
  return words.map((_, k) => words[k ^ 1])
}

test('a debris is drawn between its two poses, the short way round, about the origin of the records', () => {
  const records = new Array<number>(2 * DEBRIS_BODY_FLOATS).fill(0)
  const put = (at: number, values: number[]) =>
    values.forEach((value, k) => (records[DEBRIS_BODY_FLOATS + at + k] = value))
  put(DEBRIS_AT.previousPosition, [1, 2, 3])
  put(DEBRIS_AT.position, [3, 2, 3])
  put(DEBRIS_AT.previousRotation, turned(0.4))
  // The same turn as `turned(1.2)`, by its other quaternion.
  put(
    DEBRIS_AT.rotation,
    turned(1.2).map((v) => -v),
  )
  const origin = doubles([100000, 0, -7]),
    parents = Array.from({ length: 48 }, () => [0, 0])
  const pass = shaderRun<{ placeDebris(id: number[]): void }>(DEBRIS_PLACE_WGSL, ['placeDebris'], {
    placing: {
      count: 1,
      t: 0.25,
      origin: [0, 1, 2].map((a) => [origin[2 * a], origin[2 * a + 1], 0, 0]),
    },
    ...{ records, parents, flying: [[1, 2]] },
  })
  pass.placeDebris([0, 0, 0])
  pass.placeDebris([1, 0, 0])
  const written = new Float64Array(
      Uint32Array.from(parents.slice(32).flatMap(([high, low]) => [low, high])).buffer,
    ),
    wanted = new Float64Array(16)
  composeMatrix4At(wanted, 0, [100001.5, 2, -4], 0, turned(0.6), 0, [1, 1, 1], 0)
  for (let k = 0; k < 16; k++)
    assert.ok(Math.abs(written[k] - wanted[k]) < 1e-6, `${k}: ${written[k]}, not ${wanted[k]}`)
  assert.ok(
    parents.slice(0, 32).every(([a, b]) => a === 0 && b === 0),
    'no other parent is written',
  )
})
