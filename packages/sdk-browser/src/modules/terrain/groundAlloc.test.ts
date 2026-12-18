// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Euler } from '../../../../sdk-core/src/world/math/euler.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { groundUnder } from './ground.ts'
import { terrainGrid } from './grid.ts'
import { terrainSamples } from './samples.ts'

// Ridges 2 m high every other row of samples on a terrain turned about x and z: the ground under a
// vertical sought by its bracket and false position at every point.
test('the ground under a vertical, sought on a terrain turned about x and z, allocates nothing', () => {
  const data = terrainSamples(
    terrainGrid([2, 2], 16, 0.5),
    Float32Array.from({ length: 33 * 33 }, (_, k) => (Math.floor(k / 33) % 2) * 2),
  )
  const world = new Matrix4().compose(
    new Vector3(-3, 1, 4),
    new Quaternion().setFromEuler(new Euler(0.3, 0, -0.2)),
    new Vector3(1, 1, 1),
  )
  const inverse = new Float64Array(16)
  invertMatrix4(inverse, world.elements)
  const out = new Float64Array(3)
  let met = 0
  // Whole metres: a small integer crosses the call unboxed, so what is measured is the search's own.
  const run = (i: number) => {
    if (groundUnder(out, data, inverse, i % 17, (i * 7) % 19)) met++
  }
  for (let i = 0; i < 1000; i++) run(i)
  assert.ok(met > 300, `${met} points met`)
  const bytes = grown(run, [run, groundUnder])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} searches`)
})
