// Case 4 of the singular-normals convention (singular-normals lot): a non-finite pose is refused
// BEFORE any inversion, here at `setTransform` rather than at the scene load. Fixtures shared with
// `transformShear.test.ts`, in `transformShear.fixture.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { setWebgpuTransform } from '../../frame/render/transform.ts'
import { cisaillee, runtime, scene, versGpu } from './transformShear.fixture.ts'

test('setWebgpuTransform refuses a NaN or infinite matrix (NON_FINITE_TRANSFORM), the node stays unchanged', () => {
  const { source, mesh, worlds } = scene(),
    { rt } = runtime(source, [], worlds),
    world = worlds.of(mesh),
    untouched = Array.from(world.elements)
  for (const [index, value] of [
    [0, NaN],
    [15, Infinity],
    [7, -Infinity],
  ] as const) {
    const asked = versGpu(cisaillee(3, 6))
    asked[index] = value
    assert.throws(
      () => setWebgpuTransform(rt, 'target', asked),
      (error: unknown) =>
        error instanceof EngineError &&
        error.code === 'NON_FINITE_TRANSFORM' &&
        error.details.nodeName === 'target' &&
        error.details.index === index,
      `index ${index}=${value} not refused`,
    )
    assert.deepEqual(
      Array.from(world.elements),
      Array.from(untouched),
      'a refused pose must leave no trace on the node',
    )
  }
})
